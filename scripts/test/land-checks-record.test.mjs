// land-again-kept S1, spec 2, 3; L2, L3. A feature tip with no checks lands on its checked commit's green only when
// every commit past it touches this run's run record alone; the refusal table runs over a scratch repo's real git,
// and one landing of a record-only tip runs through `main` on a scratch origin with `gh` faked.
// landing-fixes S7, spec 14: a pending tip lands on the same rule, and refuses with its own pending line otherwise.
// The suite pins PILOT_BRANCH (scripts/gate.mjs); a bare `node --test` of this file pins the same name.
process.env.PILOT_BRANCH ||= 'pilot';

import { git, commitFile, repos, fakeGh, passing, mainSays, GREEN_RUN } from './lib/land-repos.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { githubHost } from '../../deck/host-github.mjs';
import { checkedTip, ciConfigured, provenTree, runRecordOnly } from '../checks.mjs';

const RED_RUN = { ...GREEN_RUN, conclusion: 'failure' };
const PENDING_RUN = { ...GREEN_RUN, status: 'in_progress', conclusion: null };
const RECORD = 'docs/design/kept/run.json';

/** A `gh` answering each check-runs GET from `runs[sha]`, a failure where that is null, an empty list for any other sha, and `rest` for the rest. */
const checksBySha = (runs, rest = () => assert.fail('no other gh call')) => (args) => {
  const sha = args[0] === 'api' ? /\/commits\/([0-9a-f]{40})\/check-runs/.exec(args[1])?.[1] : undefined;
  if (sha === undefined) return rest(args);
  if (runs[sha] === null) throw new Error('HTTP 502');
  const list = runs[sha] ?? [];
  return JSON.stringify({ total_count: list.length, check_runs: list });
};

/**
 * A scratch repository written by one `git fast-import`, so a symlink, an executable bit and a submodule entry are the
 * same on every OS and the fixture costs two processes: `commit(parent, edits)` queues a commit on `parent` whose tree
 * takes each `[path, mode, text]` edit, a null mode deleting the path, and returns its mark; `build()` imports the
 * queue and returns the mark-to-sha lookup.
 */
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'land-checks-record-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (args, input) => execFileSync('git', args, { cwd: dir, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  run(['init', '-q', '.']);
  const stream = [];
  let commits = 0;
  const commit = (parent, edits) => {
    const mark = `:${(commits += 1)}`;
    stream.push(`commit refs/heads/c${commits}`, `mark ${mark}`, 'committer t <t@t> 0 +0000', 'data 1', 'c');
    if (parent !== null) stream.push(`from ${parent}`);
    for (const [file, mode, text] of edits) {
      if (mode === null) stream.push(`D ${file}`);
      else if (mode === '160000') stream.push(`M ${mode} ${text} ${file}`);
      else stream.push(`M ${mode} inline ${file}`, `data ${Buffer.byteLength(text)}`, text);
    }
    stream.push('');
    return mark;
  };
  const build = () => {
    const marks = path.join(dir, 'marks');
    run(['fast-import', '--quiet', `--export-marks=${marks}`], `${stream.join('\n')}\n`);
    const shas = new Map(fs.readFileSync(marks, 'utf8').trim().split('\n').map((line) => line.split(' ')));
    return (mark) => shas.get(mark) ?? assert.fail(`no commit at ${mark}`);
  };
  return { commit, build, dir, git: (args) => run(args) };
}

/** The first commit of a scratch feature: a file, a workflow (CI configured), this run's record and a file to move. */
const rootOf = (commit) => commit(null, [['a.txt', '100644', 'a\n'], ['.github/workflows/gate.yml', '100644', 'on: push\n'], [RECORD, '100644', '{}\n'], ['notes.json', '100644', '{"moved":true}\n']]);
const recordOn = (commit) => (parent, text = '{"next":"land"}\n') => commit(parent, [[RECORD, '100644', text]]);

/** Every tip that is not record-only past its parent, as `[name, parent, tip]`. */
function notRecordOnly(commit, root) {
  const noRecord = commit(root, [[RECORD, null]]);
  return [
    ['another path', root, commit(root, [[RECORD, '100644', '{"x":1}\n'], ['a.txt', '100644', 'b\n']])],
    ['a symlink', root, commit(root, [[RECORD, '120000', '../../../a.txt']])],
    ['an executable', root, commit(root, [[RECORD, '100755', '{"x":1}\n']])],
    ['a submodule at run.json', root, commit(root, [[RECORD, '160000', 'd'.repeat(40)]])],
    ['a rename into it', noRecord, commit(noRecord, [['notes.json', null], [RECORD, '100644', '{"moved":true}\n']])],
    ["another slug's run.json", root, commit(root, [['docs/design/other/run.json', '100644', '{"x":1}\n']])],
    // `git` here trims its answer as land's does, so the first path of a bare name list would lose its space.
    ['a path that is the record behind a space', root, commit(root, [[` ${RECORD}`, '100755', 'code\n']])],
  ];
}

test('anything else past the checked commit refuses', (t) => {
  const { commit, build, git: gitOf } = scratch(t);
  const root = rootOf(commit);
  const record = recordOn(commit);
  // [name, C, tip, checks by sha, whether runRecordOnly(C, tip) reads false too]
  const rows = [
    ...notRecordOnly(commit, root).map((row) => [...row, {}, true]),
    ['a red tip', root, record(root), { tip: [RED_RUN] }, false],
    ['C red', root, record(root), { c: [RED_RUN] }, false],
    ['C pending', root, record(root), { c: [PENDING_RUN] }, false],
    ['C none', root, record(record(root, '{"a":1}\n')), {}, false],
  ];
  const landsMark = record(record(root, '{"a":1}\n'));
  const at = build();
  const said = [];
  for (const [name, cMark, tipMark, { tip: atTip = [], c: atC = [GREEN_RUN] }, treeRefuses] of rows) {
    const [c, tip] = [at(cMark), at(tipMark)];
    // C none: no ancestor holds a check run at all.
    const runs = name === 'C none' ? {} : { [c]: atC, [tip]: atTip };
    const host = githubHost(checksBySha(runs));
    if (treeRefuses) assert.equal(runRecordOnly(gitOf, c, tip, 'kept'), false, name);
    const got = checkedTip({ host, git: gitOf, sha: tip, slug: 'kept' });
    assert.deepEqual([got.ok, got.sha], [false, tip], name);
    said.push(`${name}: ${got.line}`);
  }
  assert.equal(said.length, 11);
  t.diagnostic(said.join('\n'));

  const [checked, lands] = [at(root), at(landsMark)];
  assert.equal(runRecordOnly(gitOf, checked, lands, 'kept'), true, 'two record commits over C are record-only');
  assert.equal(runRecordOnly(gitOf, checked, lands, '../kept'), false, 'a slug that leaves docs/design is no slug');
  assert.deepEqual(checkedTip({ host: githubHost(checksBySha({ [checked]: [GREEN_RUN] })), git: gitOf, sha: lands, slug: 'kept' }), { ok: true, sha: checked, line: `checks green at ${checked.slice(0, 7)} (run record to ${lands.slice(0, 7)})` });
});

/** Refuses each `[name, tip, runs by sha]` row with the tip's own pending line; a sha whose runs are null is unread. */
function refusesPending(t, gitOf, rows) {
  for (const [name, tip, runs] of rows) {
    const host = githubHost(checksBySha({ ...runs, [tip]: [PENDING_RUN] }));
    const got = checkedTip({ host, git: gitOf, sha: tip, slug: 'kept' });
    assert.deepEqual(got, { ok: false, sha: tip, line: `checks pending at ${tip.slice(0, 7)}: ${PENDING_RUN.name}` }, name);
    t.diagnostic(`${name}: ${got.line}`);
  }
}

test('one more file waits as before', (t) => {
  const { commit, build, git: gitOf } = scratch(t);
  const marks = notRecordOnly(commit, rootOf(commit));
  const at = build();
  refusesPending(t, gitOf, marks.map(([name, c, tip]) => [name, at(tip), { [at(c)]: [GREEN_RUN] }]));
});

/** `gitOf` run from `x/`, with `diff.relative` on: it drops every path outside the directory git runs in and names the rest from there. */
function inSubdirectory(dir, gitOf) {
  gitOf(['config', 'diff.relative', 'true']);
  fs.mkdirSync(path.join(dir, 'x'));
  return (args) => gitOf(['-C', 'x', ...args]);
}

test('a landing run from a subdirectory sees every path', (t) => {
  const { commit, build, dir, git: gitOf } = scratch(t);
  const root = rootOf(commit);
  const hidden = commit(root, [['a.txt', '100644', 'b\n'], [`x/${RECORD}`, '100644', '{"x":1}\n']]);
  const recordMark = recordOn(commit)(root);
  const at = build();
  const fromX = inSubdirectory(dir, gitOf);
  refusesPending(t, fromX, [['a file outside the subdirectory', at(hidden), { [at(root)]: [GREEN_RUN] }]]);
  assert.equal(runRecordOnly(fromX, at(root), at(recordMark), 'kept'), true, 'the record itself is still seen');
});

test('CI configured is seen from a subdirectory', (t) => {
  const { commit, build, dir, git: gitOf } = scratch(t);
  const root = rootOf(commit);
  const tip = build()(root);
  const fromX = inSubdirectory(dir, gitOf);
  assert.equal(ciConfigured(fromX, tip), true);
  assert.deepEqual(checkedTip({ host: githubHost(checksBySha({})), git: fromX, sha: tip, slug: 'kept' }), { ok: false, sha: tip, line: `checks none at ${tip.slice(0, 7)}` });
});

test('a changed workflow is no proof from a subdirectory', (t) => {
  const { commit, build, dir, git: gitOf } = scratch(t);
  const root = rootOf(commit);
  const changed = commit(root, [['.github/workflows/gate.yml', '100644', 'on: pull_request\n']]);
  const at = build();
  const jobs = ['ubuntu', 'macos', 'windows'].map((name) => ({ name: `gate (${name}-latest)`, conclusion: 'success', tree: 'e'.repeat(40) }));
  const proof = provenTree({ host: { testedTrees: () => jobs }, git: inSubdirectory(dir, gitOf), sha: at(changed), base: at(root) });
  assert.deepEqual(proof, { tree: null, line: 'no ci proof: .github/workflows/gate.yml changed' });
});

test('a parent that is not green waits as before', (t) => {
  const { commit, build, git: gitOf } = scratch(t);
  const root = rootOf(commit);
  const parent = recordOn(commit)(root, '{"a":1}\n');
  const tipMark = recordOn(commit)(parent);
  const at = build();
  const [older, c, tip] = [at(root), at(parent), at(tipMark)];
  refusesPending(t, gitOf, [
    ['red', tip, { [older]: [GREEN_RUN], [c]: [RED_RUN] }],
    ['cancelled by the push after it', tip, { [older]: [GREEN_RUN], [c]: [{ ...GREEN_RUN, conclusion: 'cancelled', details_url: null }] }],
    ['pending, its own parent green', tip, { [older]: [GREEN_RUN], [c]: [PENDING_RUN] }],
    ['unread', tip, { [older]: [GREEN_RUN], [c]: null }],
    ['unchecked, as is every ancestor', tip, {}],
  ]);
});

test('a check the parent never finished is waited for', (t) => {
  const { commit, build, git: gitOf } = scratch(t);
  const root = rootOf(commit);
  const tipMark = recordOn(commit)(root);
  const at = build();
  const [c, tip] = [at(root), at(tipMark)];
  const other = { ...GREEN_RUN, name: 'gate (macos-latest)' };
  const skipped = { ...GREEN_RUN, conclusion: 'skipped' };
  refusesPending(t, gitOf, [
    ['absent on the parent', tip, { [c]: [other] }],
    ['skipped on the parent', tip, { [c]: [other, skipped] }],
    ['skipped once and passed once by one name', tip, { [c]: [GREEN_RUN, skipped] }],
  ]);
});

test('a red or unread tip is refused as before', (t) => {
  const { commit, build, git: gitOf } = scratch(t);
  const root = rootOf(commit);
  const tipMark = recordOn(commit)(root);
  const at = build();
  const [c, tip] = [at(root), at(tipMark)];
  const lineAt = (runs) => {
    const { ok, sha, line } = checkedTip({ host: githubHost(checksBySha({ [c]: [GREEN_RUN], [tip]: runs })), git: gitOf, sha: tip, slug: 'kept' });
    assert.deepEqual([ok, sha], [false, tip]);
    return line;
  };
  assert.equal(lineAt([{ ...RED_RUN, name: 'gate (macos-latest)' }, PENDING_RUN]), `checks red at ${tip.slice(0, 7)}: gate (macos-latest)`);
  assert.equal(lineAt(null), `checks unread at ${tip.slice(0, 7)}: HTTP 502`);
});

/** Lands a record-only tip over a green parent through `main`, the host answering `atTip` for the tip's own checks. */
function landsRecordOnly(t, atTip) {
  const { origin, gitIn, a: work } = repos(t, 'a');
  fs.mkdirSync(path.join(work, '.github', 'workflows'), { recursive: true });
  commitFile(work, '.github/workflows/gate.yml', 'on: push\n', 'ci');
  const checked = git(work, 'rev-parse', 'HEAD');
  fs.mkdirSync(path.join(work, 'docs', 'design', 'a'), { recursive: true });
  commitFile(work, 'docs/design/a/run.json', '{"slug":"a","next":"land"}\n', 'chore(a): run record');
  const tip = git(work, 'rev-parse', 'HEAD');
  const { gh } = fakeGh();
  const host = githubHost(checksBySha({ [checked]: [GREEN_RUN], [tip]: atTip }, gh));

  const said = mainSays([], { cwd: work, git: gitIn(work), host, test: passing, wait: 0 });

  assert.equal(said.code, 0, said.out);
  assert.doesNotMatch(said.out, /checks (?:none|pending)/);
  assert.equal(git(origin, 'rev-parse', 'feat/a'), tip, 'the record-only tip is what lands');
  assert.equal(git(origin, 'rev-parse', 'pilot^2'), tip);
  t.diagnostic(said.out);
}

test('a record-only tip lands', (t) => landsRecordOnly(t, []));

test('a record-only tip still being checked lands on its green parent', (t) => landsRecordOnly(t, [PENDING_RUN]));

test('a small job lands the commit that was signed, or nothing', (t) => {
  const { origin, gitIn, a: work } = repos(t, 'a');
  const signed = git(work, 'rev-parse', 'HEAD');
  const { gh } = fakeGh();
  const land = (...argv) => mainSays(argv, { cwd: work, git: gitIn(work), host: githubHost(gh), test: passing, wait: 0 });
  const pilot = git(origin, 'rev-parse', 'pilot');
  commitFile(work, 'later.txt', 'unseen\n', 'after the Sign off');
  const refused = land('--signed', signed);
  assert.equal(refused.code, 1);
  assert.match(refused.err + refused.out, new RegExp(`feat/a has moved past ${signed.slice(0, 7)}, the commit that was signed`));
  assert.equal(git(origin, 'rev-parse', 'pilot'), pilot, 'nothing landed');
  git(work, 'reset', '-q', '--hard', signed);
  fs.mkdirSync(path.join(work, 'docs', 'design', 'a'), { recursive: true });
  commitFile(work, 'docs/design/a/run.json', '{"slug":"a"}\n', 'chore(a): run record');
  const landed = land('--signed', signed);
  assert.equal(landed.code, 0, `${landed.out}${landed.err}`);
  assert.equal(land('--signed').code, 1, 'a sha is named');
});
