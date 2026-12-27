/** S2 of build-in-layers: a run's time, usage and faults beside past features of similar size (spec 8, E11 to E13). */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main as analytics } from '../analytics.mjs';
import { publicTrailers } from '../../scripts/trailers.mjs';
import { compareRun } from '../run-compare.mjs';
import { tempDeck } from '../testUtils.mjs';

const REPO = 'C:\\fixture\\repo';
const MINUTE = 60_000;
const START = Date.parse('2026-01-01T00:00:00.000Z');

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** One commit per feature, a day apart, in one `git fast-import`: its counted lines, and 1,000 in each place that is not counted. */
function commitAll(cwd, features) {
  execFileSync('git', ['init', '-q', '-b', 'main', cwd]);
  const data = (text) => `data ${Buffer.byteLength(text)}\n${text}`;
  const lines = (n) => 'x\n'.repeat(n);
  const stream = features.filter((f) => f.lines).flatMap((f, day) => [
    'commit refs/heads/main',
    `committer t <t@localhost> ${START / 1000 + day * 86_400} +0000`,
    data([`${f.subject ?? 'feat'}(${f.slug}): S1 a part`, '', ...(f.rows ?? [])].join('\n')),
    ...[[`src/${f.slug}.txt`, f.lines], ...['docs/design', 'vendor'].map((dir) => [`${dir}/${f.slug}.txt`, 1000]), ['package-lock.json', 1000 + day]]
      .map(([file, n]) => `M 100644 inline ${file}\n${data(lines(n))}`),
  ]);
  execFileSync('git', ['-C', cwd, 'fast-import', '--quiet'], { input: stream.join('\n') });
}

/** One run's session: the pilot naming the slug, an implementer on S1, its reviewer at no cost, and another run's agent, whose brief names this run's branch. */
function transcripts(root, { slug, minutes, output, reviewer = 0, builder = 'pilot:pilot-implementer' }) {
  const dir = path.join(root, 'C--fixture-repo');
  const at = (ms) => new Date(START + ms).toISOString();
  const reply = (id, ms, tokens, content = []) => ({ type: 'assistant', timestamp: at(ms),
    message: { id: `${slug}-${id}`, model: 'claude-opus-5-5', role: 'assistant', content, usage: { input_tokens: 1, output_tokens: tokens } } });
  const jsonl = (entries) => entries.map((entry) => JSON.stringify(entry)).join('\n');
  const status = { type: 'tool_use', id: `toolu_${slug}`, name: 'mcp__plugin_pilot_deck__deck_status', input: { slug } };
  write(path.join(dir, `s-${slug}.jsonl`), jsonl([reply('pilot', 0, 70_000, [status])]));
  const agent = (id, brief, tokens, ms = minutes * MINUTE, meta = { agentType: builder }) => {
    const file = path.join(dir, `s-${slug}`, 'subagents', `agent-${id}`);
    write(`${file}.jsonl`, jsonl([{ type: 'user', timestamp: at(0), message: { role: 'user', content: brief } }, reply(id, ms, tokens)]));
    write(`${file}.meta.json`, JSON.stringify({ ...meta, description: 'PLANTED-SECRET' }));
  };
  agent(`${slug}-s1`, `PLANTED-SECRET Slice: C:\\work\\docs\\design\\${slug}\\slices\\S1.md`, output);
  agent(`${slug}-review`, 'Review the diff.', reviewer, 0, { agentType: 'pilot:typescript-reviewer', parentAgentId: `${slug}-s1` });
  agent(`${slug}-other`, `Slice: docs/design/another-run/slices/S1.md, from feat/${slug}`, 90_000);
}

const review = (id, fixed, reviewer = 'pilot:typescript-reviewer') => `Review: ${reviewer} ${id} 0/0/${fixed}/0/0 0 0 ${fixed} 0`;
const fixedBy = (source, n) => Array.from({ length: n }, (_, i) => ({ source, decision: 'kept', what: `PLANTED-SECRET ${i}`, fixed: 'abcdef0' }));

/** A repository, its transcripts and its calls log, holding `features` oldest first; the sources `compareRun` takes. */
function fixture(t, features) {
  tempDeck(t);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-compare-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const [cwd, projectsRoot, callsDir] = ['repo', 'projects', 'calls'].map((name) => path.join(root, name));
  commitAll(cwd, features);
  for (const f of features) {
    const record = { slug: f.slug, branch: `feat/${f.slug}`, slices: [{ slice: 'S1 a part', branch: `feat/${f.slug}` }], ...f.record };
    write(path.join(cwd, 'docs', 'design', f.slug, 'run.json'), JSON.stringify(record));
    if (f.plan) write(path.join(cwd, 'docs', 'design', f.slug, 'architecture.md'), f.plan);
    if (f.minutes) transcripts(projectsRoot, f);
  }
  return { cwd, repo: REPO, projectsRoot, callsDir };
}

/** The table's rows by figure, each its other cells. */
const rowsOf = (text) => new Map(text.split('\n').filter((line) => line.startsWith('| '))
  .map((line) => line.slice(1, -1).split('|').map((cell) => cell.trim())).map(([name, ...cells]) => [name, cells]));

const GATES = { gate1At: '2026-01-01T00:00:00.000Z', gate2At: '2026-01-01T02:30:00.000Z' };
/** A feature with every figure. */
const whole = (slug, { lines = 100, minutes = 60, output = 1000, reviewed = 1, after = 1, ...rest } = {}) =>
  ({ slug, lines, minutes, output, rows: [review(`a-${slug}`, reviewed)], record: { findings: fixedBy('qa', after), ...GATES }, ...rest });

test('a run stands beside past ones', (t) => {
  const sources = fixture(t, [
    whole('too-small', { lines: 49 }),
    whole('oldest', { lines: 50, minutes: 9000 }),
    whole('past-a', { lines: 50, minutes: 60, output: 1000, reviewed: 1, after: 0 }),
    whole('past-b', { lines: 200, minutes: 90, output: 2000, reviewed: 2, after: 3 }),
    whole('past-c', { minutes: 120, output: 3000, reviewed: 3, after: 4 }),
    whole('past-d', { minutes: 150, output: 4000, reviewed: 4, after: 5 }),
    whole('past-e', { minutes: 180, output: 5000, reviewed: 5, after: 6 }),
    whole('too-big', { lines: 201 }),
    whole('mine', { minutes: 100, output: 1500, reviewed: 2, after: 1 }),
    whole('later'),
  ]);

  const text = compareRun('mine', sources);

  assert.match(text, /^6 past features of similar size\b.*the 5 newest/m);
  assert.match(text, /past-e \(100\), past-d \(100\), past-c \(100\), past-b \(200\), past-a \(50\)/);
  const rows = rowsOf(text);
  assert.deepEqual(rows.get('Size, changed lines'), ['100', '100', '5 of 5']);
  assert.deepEqual(rows.get('Time, agents working'), ['1h 40m', '2h 0m', '5 of 5']);
  assert.deepEqual(rows.get('Time, Gate 1 to Gate 2'), ['2h 30m', '2h 30m', '5 of 5']);
  assert.deepEqual(rows.get('Usage, output tokens'), ['1,500', '3,000', '5 of 5']);
  assert.deepEqual(rows.get('Faults fixed'), ['3 (2 in reviews, 1 after)', '7', '5 of 5']);
  assert.equal(text.includes('PLANTED-SECRET'), false);
});

const NONE = 'not recorded';

test('missing is never zero: a figure without data says so, and its feature is left out of that median', (t) => {
  const bare = { lines: 100, record: {} };
  const sources = fixture(t, [
    whole('past-a', { minutes: 60, output: 1000, reviewed: 1, after: 1 }),
    whole('past-b', { minutes: 120, output: 3000, reviewed: 2, after: 2 }),
    { slug: 'past-bare', ...bare },
    { slug: 'mine', ...bare },
  ]);

  const text = compareRun('mine', sources);

  const rows = rowsOf(text);
  assert.deepEqual(rows.get('Time, agents working'), [NONE, '1h 30m', '2 of 3']);
  assert.deepEqual(rows.get('Time, Gate 1 to Gate 2'), [NONE, '2h 30m', '2 of 3']);
  assert.deepEqual(rows.get('Usage, output tokens'), [NONE, '2,000', '2 of 3']);
  assert.deepEqual(rows.get('Faults fixed'), [NONE, '3', '2 of 3']);
  for (const guess of ['Expected lines', "Builder's largest context", 'Agents per part']) assert.match(text, new RegExp(`^- ${guess}: ${NONE}$`, 'm'));

  const alone = rowsOf(compareRun('past-bare', { ...sources, projectsRoot: path.join(sources.cwd, 'none') }));
  assert.deepEqual(alone.get('Usage, output tokens'), [NONE, NONE, '0 of 2'], 'a median of nothing is not recorded either');
});

test('half the faults are never shown as all of them', (t) => {
  const rowsFor = (slug) => [review(`a-${slug}`, 2)];
  const kept = { source: 'qa', decision: 'kept', what: 'still open' };
  const sources = fixture(t, [
    { slug: 'in-words', lines: 100, rows: rowsFor('in-words'), record: { findings: ['kept: F1 a line from an older record'] } },
    { slug: 'still-open', lines: 100, rows: rowsFor('still-open'), record: { findings: [...fixedBy('qa', 1), kept] } },
    { slug: 'no-rows', lines: 100, record: { findings: fixedBy('qa', 3) } },
    { slug: 'clean', lines: 100, rows: [review('a-clean', 0)], record: { findings: [] } },
  ]);
  const faults = (slug) => rowsOf(compareRun(slug, sources)).get('Faults fixed')[0];

  assert.equal(faults('in-words'), '2 in reviews, after them not recorded');
  assert.equal(faults('still-open'), '2 in reviews, after them not recorded');
  assert.equal(faults('no-rows'), 'in reviews not recorded, 3 after');
  assert.equal(faults('clean'), '0 (0 in reviews, 0 after)');
});

test('a run with a review whose count is not recorded has no fault total, and stays out of the median', (t) => {
  const record = { findings: fixedBy('qa', 3) };
  const reviewed = 'Reviewed-by: pilot:typescript-reviewer: WARN';
  const sources = fixture(t, [
    whole('past-whole', { reviewed: 4, after: 1 }),
    { slug: 'in-record', lines: 100, rows: [reviewed, review('a1', 2)], record: { ...record, trailers: { S2: { at: 'abc', lines: [reviewed] } } } },
    { slug: 'in-commit', lines: 100, rows: [reviewed], record: { ...record, trailers: { S1: { at: 'abc', lines: [reviewed, review('a2', 2)] } } } },
    { slug: 'bad-row', lines: 100, rows: [review('a3', 2), 'Review: pilot:typescript-reviewer a4 1/2'], record },
    whole('mine', { reviewed: 1, after: 1 }),
  ]);

  for (const slug of ['in-record', 'in-commit', 'bad-row']) {
    assert.equal(rowsOf(compareRun(slug, sources)).get('Faults fixed')[0], '2 in reviews, others not recorded, 3 after', slug);
  }
  assert.deepEqual(rowsOf(compareRun('mine', sources)).get('Faults fixed'), ['2 (1 in reviews, 1 after)', '5', '1 of 4']);
});

test('a fault in both a review row and a finding counts once, and a validator fixes none', (t) => {
  const rows = [review('a1', 2, 'pilot:security-reviewer'), review('a2', 1, 'pilot:bug-finder'), review('a3', 1, 'validator')];
  const findings = [...fixedBy('security', 3), ...fixedBy('reviewer', 1), ...fixedBy('user', 1)];
  // The record's trailers repeat a commit's rows, as integrate writes them.
  const sources = fixture(t, [{ slug: 'mine', lines: 100, rows, record: { findings, trailers: { S1: { at: 'abc', lines: [...rows, 'Reviewed-by: x'] } } } }]);

  assert.equal(rowsOf(compareRun('mine', sources)).get('Faults fixed')[0], '5 (3 in reviews, 2 after)');
});

test('no similar feature is said', (t) => {
  const sources = fixture(t, [whole('huge', { lines: 5000 }), whole('mine'), { slug: 'uncommitted', record: {} }]);

  const text = compareRun('mine', sources);
  assert.match(text, /^0 past features of similar size/m);
  assert.deepEqual(rowsOf(text).get('Usage, output tokens'), ['1,000']);

  const unsized = compareRun('uncommitted', sources);
  assert.match(unsized, /^0 past features of similar size/m);
  assert.deepEqual(rowsOf(unsized).get('Size, changed lines'), [NONE]);
});

test('the first five are counted', (t) => {
  const plan = (section) => `# a plan\n\n## 5. Decisions\n\nExpected size: 9 changed lines in 9 layers\n\n## 8. Slices\n\n${section}\n\n## 9. Evidence\n`;
  const layered = plan('Expected size: 1,640 changed lines in 1 layer');
  const sources = fixture(t, [
    ...[1, 2].map((n) => whole(`layer-${n}`, { plan: layered })),
    whole('cut-in-slices', { plan: plan('Three parts.') }),
    ...[3, 4, 5, 6].map((n) => whole(`layer-${n}`, { plan: layered })),
  ]);
  const ask = /ask the user whether slices go/i;

  const third = compareRun('layer-3', sources);
  assert.match(third, /layer-built feature 3 of 5/);
  assert.doesNotMatch(third, ask);
  const fifth = compareRun('layer-5', sources);
  assert.match(fifth, /layer-built feature 5 of 5/);
  assert.match(fifth, ask);
  assert.match(fifth, /^- Expected lines: 1,640$/m);
  for (const slug of ['layer-6', 'cut-in-slices']) {
    const text = compareRun(slug, sources);
    assert.doesNotMatch(text, /layer-built feature/, slug);
    assert.doesNotMatch(text, ask, slug);
  }
});

test('an agent whose brief places it nowhere counts with the agent that spawned it', (t) => {
  assert.deepEqual(rowsOf(compareRun('mine', fixture(t, [whole('mine', { reviewer: 500 })]))).get('Usage, output tokens'), ['1,500']);
});

test('a run whose builders are in no transcript has no time or usage, since what is left is a part of it', (t) => {
  const rows = rowsOf(compareRun('mine', fixture(t, [whole('mine', { builder: 'pilot:pilot-qa' })])));
  assert.deepEqual([rows.get('Time, agents working'), rows.get('Usage, output tokens')], [[NONE], [NONE]]);
});

test('what would correct the size guess: the largest context of a builder of this run, and the builds each part took', (t) => {
  const slices = ['S1 a part', 'S2 (dropped)', 'S3 a part'].map((slice) => ({ slice }));
  const agents = [{ agent: 'pilot-implementer', slice: 'S1' }, { agent: 'pilot-qa' }, { agent: 'pilot-implementer', slice: 'S3' }, { agent: 'pilot-implementer', slice: 'S1' }];
  const sources = fixture(t, [whole('mine', { record: { slices, agents } })]);
  const call = (agentId, context) => JSON.stringify({ ts: '2026-01-01T00:00:00.000Z', agentId, agentType: 'pilot:pilot-implementer', context });
  write(path.join(sources.callsDir, 'calls-2026-01.jsonl'), [call('mine-s1', 41_000), call('mine-s1', 186_000), call('mine-s1', 90_000), call('mine-other', 230_000), '{"agentId":"mine-s1"'].join('\n'));

  const text = compareRun('mine', sources);

  assert.match(text, /^- Builder's largest context: 186,000 tokens$/m);
  assert.match(text, /^- Agents per part: S1 2, S2 not recorded, S3 1$/m);
});

test('a run kept in the run store is found, with its commits on the base the checkout does not stand on', (t) => {
  const sources = fixture(t, [whole('past-a'), whole('mine')]);
  const git = (...args) => execFileSync('git', ['-C', sources.cwd, ...args], { stdio: 'pipe' });
  git('update-ref', 'refs/remotes/origin/work', 'main');
  git('update-ref', 'refs/heads/main', 'main~1');
  git('config', 'pilot.plans', 'fixture-key');
  const [from, to] = [path.join(sources.cwd, 'docs', 'design', 'mine'), path.join(process.env.PILOT_DECK_DIR, 'plans', 'fixture-key', 'mine')];
  const record = JSON.parse(fs.readFileSync(path.join(from, 'run.json'), 'utf8'));
  write(path.join(to, 'run.json'), JSON.stringify({ ...record, base: 'work' }));
  write(path.join(to, 'architecture.md'), '## 8. Slices\n\nExpected size: 90 changed lines in 1 layer\n');
  fs.rmSync(from, { recursive: true });

  const text = compareRun('mine', sources);

  assert.match(text, /^1 past feature of similar size\b.*: past-a \(100\)/m);
  assert.deepEqual(rowsOf(text).get('Size, changed lines'), ['100', '100', '1 of 1']);
  assert.match(text, /layer-built feature 1 of 5/);
});

test('a run in the run store has a fault total, its counts being in its record alone, unless a commit names a review the record lacks', (t) => {
  const reviewed = 'Reviewed-by: pilot:typescript-reviewer: WARN';
  const lines = [reviewed, review('a1', 2)];
  const record = { findings: fixedBy('qa', 1), trailers: { S1: { at: 'abc', lines } } };
  const rows = publicTrailers('store', lines);
  const sources = fixture(t, [
    { slug: 'counted', lines: 100, rows, record },
    { slug: 'uncounted', lines: 100, rows: [...rows, 'Reviewed-by: pilot:rust-reviewer: WARN'], record },
    { slug: 'same-words', lines: 100, rows: [...rows, reviewed], record },
    { slug: 'in-repo', lines: 100, rows: [...lines, 'Review: validator v1 0/1/0/0/0 1 0 0 0', 'Reviewed-by: pilot:rust-reviewer: WARN'], record: { findings: record.findings } },
  ]);
  execFileSync('git', ['-C', sources.cwd, 'config', 'pilot.plans', 'fixture-key']);
  for (const slug of ['counted', 'uncounted', 'same-words']) {
    const from = path.join(sources.cwd, 'docs', 'design', slug);
    write(path.join(process.env.PILOT_DECK_DIR, 'plans', 'fixture-key', slug, 'run.json'), fs.readFileSync(path.join(from, 'run.json'), 'utf8'));
    fs.rmSync(from, { recursive: true });
  }

  assert.equal(rowsOf(compareRun('counted', sources)).get('Faults fixed')[0], '3 (2 in reviews, 1 after)');
  for (const slug of ['uncounted', 'same-words', 'in-repo']) {
    assert.equal(rowsOf(compareRun(slug, sources)).get('Faults fixed')[0], '2 in reviews, others not recorded, 1 after', slug);
  }
});

test('the command prints the comparison, and refuses a run with no record by name', (t) => {
  const { cwd, repo, projectsRoot } = fixture(t, [whole('mine')]);
  const written = { stdout: '', stderr: '' };
  for (const name of ['stdout', 'stderr']) t.mock.method(process[name], 'write', (chunk) => { written[name] += chunk; return true; });
  const codes = ['mine', 'nobody'].map((slug) => analytics([slug, '--compare'], { cwd, repo, projectsRoot }));
  t.mock.restoreAll();

  assert.deepEqual(codes, [0, 1]);
  assert.match(written.stdout, /^### mine beside past features\n/);
  assert.match(written.stderr, /^pilot analytics: no readable run record for "nobody"/);
});
