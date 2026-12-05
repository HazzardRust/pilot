// land-again-kept S1, spec 2, 3; L2, L3. A feature tip with no checks lands on its checked commit's green only when
// every commit past it touches this run's run record alone; the refusal table runs over a scratch repo's real git,
// and one landing of a record-only tip runs through `main` on a scratch origin with `gh` faked.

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
 * A scratch repository built through git's plumbing, so a symlink, an executable bit and a submodule entry are the same
 * on every OS: `commit(parent, edits)` writes a commit on `parent` whose tree takes each `[path, mode, text]` edit,
 * a null mode deleting the path.
 */
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'land-checks-record-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'index.scratch'), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const run = (args, input) => execFileSync('git', args, { cwd: dir, env, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  run(['init', '-q', '.']);
  const commit = (parent, edits) => {
    if (parent === null) run(['read-tree', '--empty']);
    else run(['read-tree', parent]);
    for (const [file, mode, text] of edits) {
      if (mode === null) run(['update-index', '--force-remove', file]);
      else run(['update-index', '--add', '--cacheinfo', `${mode},${mode === '160000' ? text : run(['hash-object', '-w', '--stdin'], text)},${file}`]);
    }
    const tree = run(['write-tree']);
    return run(['commit-tree', tree, ...(parent === null ? [] : ['-p', parent]), '-m', 'c'], '');
  };
  return { commit, git: (args) => run(args) };
}

test('anything else past the checked commit refuses', (t) => {
  const { commit, git: gitOf } = scratch(t);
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
  const said = [];
  for (const [name, c, tip, { tip: atTip = [], c: atC = [GREEN_RUN] }, treeRefuses] of rows) {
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

  const lands = record(record(root, '{"a":1}\n'));
  assert.equal(runRecordOnly(gitOf, root, lands, 'kept'), true, 'two record commits over C are record-only');
  assert.equal(runRecordOnly(gitOf, root, lands, '../kept'), false, 'a slug that leaves docs/design is no slug');
  assert.deepEqual(checkedTip({ host: githubHost(checksBySha({ [root]: [GREEN_RUN] })), git: gitOf, sha: lands, slug: 'kept' }), { ok: true, sha: root, line: `checks green at ${root.slice(0, 7)} (run record to ${lands.slice(0, 7)})` });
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
