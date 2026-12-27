/**
 * Every reviewer spawn is one `Review:` trailer row with its counts (S13), and `pilot review-stats`
 * adds them per reviewer, before and after the first bug-finder row, joined to the calls log on
 * `agentId` (code-review-overhaul spec 15). Runs from before the rows existed carry only
 * `Reviewed-by:`: their verdicts are counted and their tokens joined by reviewer type and month.
 */
import './lib/fake-home.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { trailerRefusal } from '../trailers.mjs';
import { main, reviewStats } from '../review-stats.mjs';

// One call row captured from ~/.claude/pilot/calls/calls-2026-12.jsonl (a typescript-reviewer
// spawn); each fixture row overrides only the fields the join reads.
const CAPTURED = {"ts":"2026-12-01T00:49:29.231Z","session":"fd86e6a1-84d9-4536-b802-b09f5f6a9cd2","transcript":"C--Users-jrylk-Projects-pilot/fd86e6a1-84d9-4536-b802-b09f5f6a9cd2/subagents/agent-a6bc66b5f2bd46df7.jsonl","cwd":"C:\\Users\\jrylk\\Projects\\pilot","branch":"main","subagent":true,"agentId":"a6bc66b5f2bd46df7","agentType":"pilot:typescript-reviewer","spawnDepth":2,"attributionAgent":"pilot:typescript-reviewer","attributionPlugin":"pilot","model":"claude-sonnet-5-5","requestedModel":"claude-sonnet-5-5","effort":"medium","speed":"standard","tier":"standard","version":"2.1.332","entrypoint":"cli","msg":"msg_011Cha5zmLk9XouJYw7owEYD","req":"req_011Cha5zmD4KnsDrao5ycTjb","stop":"tool_use","input":2,"cacheWrite":18342,"cacheWrite5m":18342,"cacheWrite1h":0,"cacheRead":0,"output":127,"thinking":0,"context":18344,"webSearch":0,"webFetch":0,"thinkingMs":null,"gapMs":null,"tools":["Bash"],"shell":["git"],"spawned":[]};

// The real path, as `git worktree list` prints it (macOS's /var is /private/var).
const tmp = (t) => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'review-stats-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

// The commits go in by one `git fast-import`, so a fixture costs two processes whatever its length.
const fixtureRepo = (t, commits) => {
  const root = tmp(t);
  execFileSync('git', ['-C', root, 'init', '-q', '-b', 'main'], { stdio: 'pipe' });
  const data = (text) => `data ${Buffer.byteLength(text)}\n${text}`;
  const stream = commits.flatMap(({ date, subject, trailers }) => {
    const when = `${Date.parse(date) / 1000} +0000`;
    return ['commit refs/heads/main', `author t <t@t> ${when}`, `committer t <t@t> ${when}`,
      data(`${subject}\n\nWhy it changed.\n\n${trailers.join('\n')}\n`), ''];
  });
  execFileSync('git', ['-C', root, 'fast-import', '--quiet', '--done'], { input: [...stream, 'done', ''].join('\n'), stdio: 'pipe' });
  return root;
};

// A call's `cwd` is the session's: the fixture repo unless a row names another.
const fixtureCalls = (t, rows, cwd = CAPTURED.cwd) => {
  const dir = tmp(t);
  const byMonth = new Map();
  for (const [agentId, agentType, ts, input, cacheWrite, cacheRead, output, at = cwd] of rows) {
    const month = ts.slice(0, 7);
    const line = JSON.stringify({ ...CAPTURED, ts, cwd: at, agentId, agentType, attributionAgent: agentType, input, cacheWrite, cacheRead, output });
    byMonth.set(month, [...(byMonth.get(month) ?? []), line]);
  }
  for (const [month, lines] of byMonth) fs.writeFileSync(path.join(dir, `calls-${month}.jsonl`), lines.join('\n') + '\n');
  return dir;
};

const tokens = (input, cacheWrite, cacheRead, output) => ({ input, cacheWrite, cacheRead, output });
const row = (reviewer, era, fields) => ({
  reviewer, era, spawns: 1, findings: {}, confirmed: 0, refuted: 0, fixed: 0, argued: 0, verdicts: {}, tokens: tokens(0, 0, 0, 0), ...fields,
});

test('a review row is a recorded trailer', () => {
  assert.equal(trailerRefusal('Review: pilot:typescript-reviewer a6bc66b5f2bd46df7 0/1/2/0/0 0 1 1 1'), null);
  assert.match(trailerRefusal('Review: pilot:bug-finder a444 0/0/0/0/0 0 0 0 0\nCo-Authored-By: x <x@x>'), /line break/);
  assert.match(trailerRefusal(`Review: pilot:bug-finder a444 0/0/0/1/0 0 0 0 1 ${'x'.repeat(400)}`), /longer than 400/);
});

// One row per reviewer spawn (S13, A5 overturned): findings by C/H/M/L/P, then confirmed, refuted, fixed, argued.
const SLICE_B = [
  'Review: pilot:typescript-reviewer a333 0/0/0/0/0 0 0 0 0',
  'Review: pilot:bug-finder a444 1/0/0/0/0 1 0 1 0',
  'Review: validator a555 1/0/0/0/0 1 0 0 0',
  'Reviewed-by: pilot:typescript-reviewer: APPROVE',
  'Reviewed-by: pilot:bug-finder: WARN one fixed',
  'Evidence: B1 test: red then green',
];

test('counts and tokens per reviewer', (t) => {
  const root = fixtureRepo(t, [
    { date: '2026-11-20T10:00:00Z', subject: 'feat(x): S1 one', trailers: [
      // Distinct counts pin each severity's place in C/H/M/L/P; the bug finder's row pins C.
      'Review: pilot:typescript-reviewer a111 0/1/2/3/4 0 1 1 1',
      'Review: validator a222 0/1/0/0/0 0 1 0 0',
      'Reviewed-by: pilot:typescript-reviewer: APPROVE',
      'Evidence: B1 test: red then green',
    ] },
    { date: '2026-12-02T10:00:00Z', subject: 'feat(x): S2 two', trailers: SLICE_B },
    // The run-record commit after an integration carries the same lines again: counted once.
    { date: '2026-12-02T10:05:00Z', subject: 'chore(x): run record', trailers: SLICE_B },
    // So does integrate's merge of the base into the feat branch (e3c1374a after 3bcb340f).
    { date: '2026-12-02T10:06:00Z', subject: 'Merge base feat/y', trailers: SLICE_B },
  ]);
  const callsDir = fixtureCalls(t, [
    ['a111', 'pilot:typescript-reviewer', '2026-11-20T09:00:00Z', 2, 100, 1000, 10],
    ['a111', 'pilot:typescript-reviewer', '2026-11-20T09:01:00Z', 3, 0, 2000, 20],
    ['a222', 'pilot:typescript-reviewer', '2026-11-20T09:02:00Z', 1, 50, 500, 5],
    ['a333', 'pilot:typescript-reviewer', '2026-12-02T09:00:00Z', 2, 70, 700, 7],
    ['a444', 'Explore', '2026-12-02T09:00:00Z', 4, 400, 4000, 40],
    ['a555', 'pilot:bug-finder', '2026-12-02T09:01:00Z', 1, 30, 300, 3],
    // An unrecorded spawn in a recorded month is not anyone's row.
    ['a999', 'pilot:typescript-reviewer', '2026-11-21T09:00:00Z', 9, 9, 9, 9],
  ]);
  const { rows, notes } = reviewStats({ root, callsDir });
  assert.deepEqual(rows, [
    row('pilot:typescript-reviewer', 'before', { findings: { HIGH: 1, MEDIUM: 2, LOW: 3, 'PRE-EXISTING': 4 }, refuted: 1, fixed: 1, argued: 1, verdicts: { approve: 1 }, tokens: tokens(5, 100, 3000, 30) }),
    // A validator's row is its spawn and its confirmed or refuted, not the finding's severity again.
    row('validator', 'before', { refuted: 1, tokens: tokens(1, 50, 500, 5) }),
    row('pilot:bug-finder', 'after', { findings: { CRITICAL: 1 }, confirmed: 1, fixed: 1, verdicts: { warn: 1 }, tokens: tokens(4, 400, 4000, 40) }),
    row('pilot:typescript-reviewer', 'after', { verdicts: { approve: 1 }, tokens: tokens(2, 70, 700, 7) }),
    row('validator', 'after', { confirmed: 1, tokens: tokens(1, 30, 300, 3) }),
  ]);
  assert.deepEqual(notes, []);
});

test('old runs are said, not invented', (t) => {
  const root = fixtureRepo(t, [
    { date: '2026-11-10T10:00:00Z', subject: 'feat(x): S1 one', trailers: [
      'Reviewed-by: pilot:typescript-reviewer: APPROVE',
      'Reviewed-by: pilot:security-reviewer: block, the token is logged',
      'Evidence: B1 test: one',
    ] },
    { date: '2026-11-12T10:00:00Z', subject: 'feat(x): S2 two', trailers: [
      'Reviewed-by: pilot:typescript-reviewer: WARN',
      // Older slices carry a bare reviewer with no verdict (0bba7932) and a verdict word that is an Object key.
      'Reviewed-by: pilot:rust-reviewer',
      'Reviewed-by: pilot:go-reviewer: constructor',
      'Evidence: B1 test: two',
    ] },
    // Two QA fixes with the same lines are two slices (ec43b3e0, fc2e0f65), not a run record's repeat.
    { date: '2026-11-13T10:00:00Z', subject: 'fix(x): QA: one', trailers: ['Reviewed-by: pilot:rust-reviewer'] },
    { date: '2026-11-13T11:00:00Z', subject: 'fix(x): QA: two', trailers: ['Reviewed-by: pilot:rust-reviewer'] },
  ]);
  const worktree = path.join(tmp(t), 'wt');
  execFileSync('git', ['-C', root, 'worktree', 'add', '-q', '--detach', worktree], { stdio: 'pipe' });
  const callsDir = fixtureCalls(t, [
    ['b1', 'pilot:typescript-reviewer', '2026-11-10T09:00:00Z', 1, 10, 100, 1],
    ['b2', 'pilot:typescript-reviewer', '2026-11-12T09:00:00Z', 2, 20, 200, 2],
    ['b3', 'pilot:typescript-reviewer', '2026-12-01T09:00:00Z', 50, 50, 50, 50],
    ['b4', 'pilot:security-reviewer', '2026-11-10T09:00:00Z', 4, 40, 400, 4],
    // The same type and month from another repository is not this one's (QA-F2: 189 electrical-sales spawns).
    ['b5', 'pilot:typescript-reviewer', '2026-11-11T09:00:00Z', 70, 70, 70, 70, path.join(os.tmpdir(), 'elsewhere')],
    // A worktree of the repository is the repository's.
    ['b6', 'pilot:typescript-reviewer', '2026-11-12T09:30:00Z', 5, 5, 5, 5, worktree],
    // The repository spelled with backslashes and a trailing one, and upper-cased where paths ignore case.
    ['b7', 'pilot:typescript-reviewer', '2026-11-12T09:40:00Z', 1, 1, 1, 1, `${(process.platform === 'win32' ? root.toUpperCase() : root).split(path.sep).join('\\')}\\`],
  ], root);
  const { rows, notes } = reviewStats({ root, callsDir });
  assert.deepEqual(rows, [
    row('pilot:go-reviewer', 'before', { verdicts: { constructor: 1 } }),
    row('pilot:rust-reviewer', 'before', { spawns: 3, verdicts: { '?': 3 } }),
    row('pilot:security-reviewer', 'before', { verdicts: { block: 1 }, tokens: tokens(4, 40, 400, 4) }),
    row('pilot:typescript-reviewer', 'before', { spawns: 2, verdicts: { approve: 1, warn: 1 }, tokens: tokens(9, 36, 306, 9) }),
  ]);
  assert.equal(notes.length, 2);
  assert.match(notes[0], /4 slices carry only Reviewed-by/);
  assert.match(notes[0], /rows were not recorded/);
  assert.match(notes[1], /^pilot:go-reviewer before, pilot:rust-reviewer before: tokens 0 for the 4 spawns from before the rows/);
});

test('a bare reviewer name is the pilot type, and a bug-finder verdict alone starts the after era', (t) => {
  const root = fixtureRepo(t, [
    { date: '2026-12-01T10:00:00Z', subject: 'feat(x): S1 one', trailers: ['Reviewed-by: pilot:typescript-reviewer: APPROVE'] },
    // QA's scratch S1: the bug finder reviewed it, but recorded no Review: row of its own.
    { date: '2026-12-02T10:00:00Z', subject: 'feat(x): S2 two', trailers: [
      'Review: typescript-reviewer a111 0/0/0/1/0 0 0 1 0',
      'Reviewed-by: pilot:typescript-reviewer: APPROVE',
      'Reviewed-by: pilot:bug-finder: APPROVE',
    ] },
    { date: '2026-12-03T10:00:00Z', subject: 'feat(x): S3 three', trailers: ['Review: bug-finder a222 0/0/0/0/0 0 0 0 0', 'Review: validator a333 0/1/0/0/0 0 1 0 0'] },
  ]);
  const { rows } = reviewStats({ root, callsDir: tmp(t) });
  assert.deepEqual(rows.map((r) => `${r.reviewer} ${r.era} ${r.spawns}`), [
    'pilot:typescript-reviewer before 1',
    'pilot:bug-finder after 2',
    'pilot:typescript-reviewer after 1',
    'validator after 1',
  ]);
  const ts = rows.find((r) => r.reviewer === 'pilot:typescript-reviewer' && r.era === 'after');
  assert.deepEqual([ts.findings, ts.fixed, ts.verdicts], [{ LOW: 1 }, 1, { approve: 1 }]);
});

test('a feature-review commit\'s Review: rows are counted, as the sweep\'s rows ride it (S15, A10)', (t) => {
  const root = fixtureRepo(t, [
    { date: '2026-12-02T10:00:00Z', subject: 'feat(x): S1 one', trailers: ['Review: pilot:typescript-reviewer a111 0/0/0/0/0 0 0 0 0'] },
    { date: '2026-12-03T10:00:00Z', subject: 'fix(x): feature review', trailers: ['Review: pilot:bug-finder a222 0/1/0/0/0 1 0 1 0', 'Review: pilot:bug-finder a333 0/0/0/0/0 0 0 0 0'] },
  ]);
  const { rows } = reviewStats({ root, callsDir: tmp(t) });
  const bug = rows.find((r) => r.reviewer === 'pilot:bug-finder' && r.era === 'after');
  assert.deepEqual([bug.spawns, bug.findings, bug.confirmed, bug.fixed], [2, { HIGH: 1 }, 1, 1]);
});

test('a row whose old spawns joined no tokens says so', (t) => {
  const root = fixtureRepo(t, [
    { date: '2026-12-01T10:00:00Z', subject: 'feat(x): S1 one', trailers: ['Reviewed-by: pilot:typescript-reviewer: APPROVE'] },
    { date: '2026-12-02T10:00:00Z', subject: 'feat(x): S2 two', trailers: ['Reviewed-by: pilot:bug-finder: APPROVE', 'Reviewed-by: pilot:typescript-reviewer: WARN'] },
  ]);
  // December's typescript-reviewer calls go to the before era, which claims the month first; the bug finder has none.
  const callsDir = fixtureCalls(t, [['c1', 'pilot:typescript-reviewer', '2026-12-01T09:00:00Z', 1, 1, 1, 1]], root);
  const { rows, notes } = reviewStats({ root, callsDir });
  assert.deepEqual(rows.map((r) => `${r.reviewer} ${r.era} ${r.spawns} ${r.tokens.input}`), [
    'pilot:typescript-reviewer before 1 1',
    'pilot:bug-finder after 1 0',
    'pilot:typescript-reviewer after 1 0',
  ]);
  assert.ok(notes.includes('pilot:bug-finder after, pilot:typescript-reviewer after: tokens 0 for the 2 spawns from before the rows: no tokens of that type and month in the calls log, or the other era counted the month'), notes.join('\n'));
});

test('a calls line that is not JSON is said and skipped; an unknown option exits 2', (t) => {
  const root = fixtureRepo(t, [{ date: '2026-12-02T10:00:00Z', subject: 'one', trailers: ['Review: pilot:bug-finder a444 0/0/0/0/0 0 0 0 0'] }]);
  const callsDir = tmp(t);
  fs.writeFileSync(path.join(callsDir, 'calls-2026-12.jsonl'), '{"agentId":"a444", torn\n');
  const { notes } = reviewStats({ root, callsDir });
  assert.ok(notes.includes('1 calls log lines were not JSON and were skipped'), notes.join('\n'));
  let said = '';
  const code = main(['--bogus'], { cwd: root, callsDir, out: { write: () => {} }, err: { write: (s) => { said += s; } } });
  assert.equal(code, 2);
  assert.match(said, /^usage: pilot review-stats/);
});

test('since a ref counts only the commits after it; a bad ref exits 2', (t) => {
  const root = fixtureRepo(t, [
    { date: '2026-11-10T10:00:00Z', subject: 'one', trailers: ['Reviewed-by: pilot:typescript-reviewer: APPROVE'] },
    { date: '2026-12-02T10:00:00Z', subject: 'two', trailers: ['Review: pilot:bug-finder a444 0/0/0/0/0 0 0 0 0'] },
  ]);
  const callsDir = tmp(t);
  const { rows } = reviewStats({ root, callsDir, since: 'HEAD~1' });
  assert.deepEqual(rows.map((r) => `${r.reviewer} ${r.era}`), ['pilot:bug-finder after']);
  assert.throws(() => reviewStats({ root, callsDir, since: 'no-such-ref' }), (err) => err.code === 'BAD_REF');
  let said = '';
  const code = main(['--since', 'no-such-ref'], { cwd: root, callsDir, out: { write: () => {} }, err: { write: (s) => { said += s; } } });
  assert.equal(code, 2);
  assert.match(said, /no-such-ref/);
});

test('an old per-finding row is said, not counted; the table says when no validator ran and when no calls log is found', (t) => {
  const root = fixtureRepo(t, [{ date: '2026-12-02T10:00:00Z', subject: 'one', trailers: [
    'Review: pilot:bug-finder a444 0/0/0/0/0 0 0 0 0',
    // S6's grammar, one row per finding and a none row (A5, overturned by S13): skipped under the note.
    'Review: pilot:bug-finder a666 HIGH confirmed fixed scripts/x.mjs:3',
    'Review: pilot:bug-finder a777 none - - -',
    'Review: pilot:bug-finder a444 0/0/0/0 0 0 0 0',
    'Review: \x1b[31mpilot:bug-finder a444 0/0/0/1/0 0 0 0 0',
  ] }]);
  const callsDir = path.join(tmp(t), 'missing');
  let printed = '';
  const code = main([], { cwd: root, callsDir, out: { write: (s) => { printed += s; } }, err: { write: () => {} } });
  assert.equal(code, 0);
  assert.match(printed, /^pilot:bug-finder\s+after\s+1\b/m);
  assert.match(printed, /^validators: 0$/m);
  assert.match(printed, /no calls log/);
  assert.match(printed, /4 Review: rows did not follow the row grammar/);
  assert.doesNotMatch(printed, /\x1b/);
  let json = '';
  main(['--json'], { cwd: root, callsDir, out: { write: (s) => { json += s; } }, err: { write: () => {} } });
  assert.deepEqual(JSON.parse(json).rows.map((r) => [r.reviewer, r.spawns, r.findings, r.confirmed, r.fixed]), [['pilot:bug-finder', 1, {}, 0, 0]]);
});
