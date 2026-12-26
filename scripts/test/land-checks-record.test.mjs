// land-again-kept S1, spec 2, 3; L2, L3. A feature tip with no checks lands on its checked commit's green only when
// every commit past it touches this run's run record alone; the refusal table runs over a scratch repo's real git,
// and one landing of a record-only tip runs through `main` on a scratch origin with `gh` faked.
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
import { checkedTip, runRecordOnly } from '../checks.mjs';

const RED_RUN = { ...GREEN_RUN, conclusion: 'failure' };
const PENDING_RUN = { ...GREEN_RUN, status: 'in_progress', conclusion: null };
const RECORD = 'docs/design/kept/run.json';

/** A `gh` answering each check-runs GET from `runs[sha]`, an empty list for any other sha, and `rest` for the rest. */
const checksBySha = (runs, rest = () => assert.fail('no other gh call')) => (args) => {
  const sha = args[0] === 'api' ? /\/commits\/([0-9a-f]{40})\/check-runs/.exec(args[1])?.[1] : undefined;
  if (sha === undefined) return rest(args);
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
  return { commit, build, git: (args) => run(args) };
}

test('anything else past the checked commit refuses', (t) => {
  const { commit, build, git: gitOf } = scratch(t);
  const root = commit(null, [['a.txt', '100644', 'a\n'], ['.github/workflows/gate.yml', '100644', 'on: push\n'], [RECORD, '100644', '{}\n'], ['notes.json', '100644', '{"moved":true}\n']]);
  const record = (parent, text = '{"next":"land"}\n') => commit(parent, [[RECORD, '100644', text]]);
  const noRecord = commit(root, [[RECORD, null]]);
  // [name, C, tip, checks by sha, whether runRecordOnly(C, tip) reads false too]
  const rows = [
    ['another path', root, commit(root, [[RECORD, '100644', '{"x":1}\n'], ['a.txt', '100644', 'b\n']]), {}, true],
    ['a symlink', root, commit(root, [[RECORD, '120000', '../../../a.txt']]), {}, true],
    ['an executable', root, commit(root, [[RECORD, '100755', '{"x":1}\n']]), {}, true],
    ['a submodule at run.json', root, commit(root, [[RECORD, '160000', 'd'.repeat(40)]]), {}, true],
    ['a rename into it', noRecord, commit(noRecord, [['notes.json', null], [RECORD, '100644', '{"moved":true}\n']]), {}, true],
    ["another slug's run.json", root, commit(root, [['docs/design/other/run.json', '100644', '{"x":1}\n']]), {}, true],
    ['a red tip', root, record(root), { tip: [RED_RUN] }, false],
    ['a pending tip', root, record(root), { tip: [PENDING_RUN] }, false],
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

test('a record-only tip lands', (t) => {
  const { origin, gitIn, a: work } = repos(t, 'a');
  fs.mkdirSync(path.join(work, '.github', 'workflows'), { recursive: true });
  commitFile(work, '.github/workflows/gate.yml', 'on: push\n', 'ci');
  const checked = git(work, 'rev-parse', 'HEAD');
  fs.mkdirSync(path.join(work, 'docs', 'design', 'a'), { recursive: true });
  commitFile(work, 'docs/design/a/run.json', '{"slug":"a","next":"land"}\n', 'chore(a): run record');
  const tip = git(work, 'rev-parse', 'HEAD');
  const { gh } = fakeGh();
  const host = githubHost(checksBySha({ [checked]: [GREEN_RUN] }, gh));

  const said = mainSays([], { cwd: work, git: gitIn(work), host, test: passing, wait: 0 });

  assert.equal(said.code, 0, said.out);
  assert.doesNotMatch(said.out, /checks none/);
  assert.equal(git(origin, 'rev-parse', 'feat/a'), tip, 'the record-only tip is what lands');
  assert.equal(git(origin, 'rev-parse', 'pilot^2'), tip);
  t.diagnostic(said.out);
});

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
