/**
 * `pilot integrate` deletes the slice it merged, once the push has succeeded (pilot-fork
 * spec 6, 8; L4, L5, A2), through S6's `deleteMerged`: a PR gh reads MERGED at the tip, or
 * with no PR a tip that is an ancestor of the pushed feat branch. Red, `--no-push` and a PR
 * still open delete nothing. gh is injected; every remote is a scratch bare repository.
 */

// A red run's log goes under a home of this process's own, never the real one; the
// fixture seam imports fake-home.mjs first.
import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { integrate } = await import('../integrate.mjs');
const { githubHost } = await import('../../deck/host-github.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const passing = `node -e "console.log('ℹ pass 3'); console.log('ℹ fail 0')"`;
const failing = `node -e "console.log('✖ broken thing (1.2ms)'); console.log('ℹ pass 2'); console.log('ℹ fail 1'); process.exit(1)"`;

/**
 * `origin.git` with `main` and `feat/x`, and a second bare repository, named `second` in the work clone.
 * `pilot` and `slice/x-s1` (adding a.txt) go where `runs` says: `origin`, `second`, or `none`
 * for local branches.
 */
function scratchRepos(t, runs) {
  return gitFixture(t, `integrate-prune:scratchRepos:${runs}`, (root) => buildScratchRepos(root, runs));
}

function buildScratchRepos(root, runs) {
  const base = { branch: 'main', files: { 'base.txt': 'base\n' }, message: 'base' };
  const slice = { branch: 'slice/x-s1', files: { 'a.txt': 'a\n' }, message: 'the slice' };
  // Off origin, `pilot` and the slice are seeded apart: the same history fast-imported again
  // writes the same commits, so its base is origin's feat/x.
  const apart = () => {
    const dir = path.join(root, 'apart');
    fs.mkdirSync(dir);
    return seed(dir, [{ ...base, branch: 'pilot' }, slice]);
  };
  const { origin, sha } = runs === 'origin' ? seed(root, [base, slice], { 'feat/x': 'main', pilot: 'main' }) : seed(root, [base], { 'feat/x': 'main' });
  const elsewhere = runs === 'origin' ? undefined : apart();
  const second = runs === 'second' ? elsewhere.origin : path.join(root, 'second.git');
  if (runs !== 'second') git(root, 'init', '-q', '--bare', '-b', 'main', second);
  const work = path.join(root, 'work');
  git(root, 'clone', '-q', '-b', 'feat/x', origin, work);
  git(work, 'remote', 'add', 'second', second);
  if (runs !== 'origin') git(work, 'config', 'pilot.remote', runs);
  if (runs === 'second') git(work, 'fetch', '-q', 'second');
  if (runs === 'none') {
    git(work, 'fetch', '-q', elsewhere.origin, 'slice/x-s1:slice/x-s1');
    git(work, 'branch', '-q', 'pilot', 'feat/x');
  }
  return { origin, second, work, tip: (elsewhere ?? { sha }).sha['slice/x-s1'] };
}

/** A gh answering PR #4 for slice/x-s1 in `state` at `tip`, or no PR when `state` is null. */
function ghWith(state, tip, asked = []) {
  return (args) => {
    asked.push(args);
    if (args[0] !== 'pr' || state === null) return '[]';
    const fields = args[args.indexOf('--json') + 1];
    if (fields === 'number,title') return JSON.stringify([{ number: 4, title: 'feat(x): S1 the slice' }]);
    return JSON.stringify([{ number: 4, state, headRefName: 'slice/x-s1', headRefOid: tip, isCrossRepository: false }]);
  };
}

const listed = (bare) => git(bare, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/').split('\n');
// No holder by default: the real process table would make the verdict depend on this machine.
const options = (work, gh, more = {}) => ({ cwd: work, test: passing, install: () => {}, host: githubHost(gh), wait: 0, holder: () => null, ...more });

test('a merged slice is deleted after the push', (t) => {
  const { origin, work, tip } = scratchRepos(t, 'origin');

  const result = integrate('slice/x-s1', options(work, ghWith('MERGED', tip)));

  assert.equal(result.ok, true, result.line);
  assert.match(result.line, /; pushed; deleted slice\/x-s1$/);
  // The deck takes a whole sha, so an abbreviated one is a merge nobody records (run-facts S3).
  assert.equal(result.sha, git(origin, 'rev-parse', 'feat/x'));
  assert.equal(git(origin, 'rev-parse', 'feat/x'), git(work, 'rev-parse', 'HEAD'), 'feat/x pushed first');
  assert.ok(!listed(origin).includes('slice/x-s1'), 'origin no longer lists the slice');
});

/** A worktree of `work` on a new local `slice/x-s1` at `tip`, in a temp dir removed after the test. */
function sliceTree(t, work, tip) {
  // The slashes git prints, which the line carries.
  // realpath.native: on macOS os.tmpdir() is under the /var symlink, and git prints /private/var;
  // on Windows it may be an 8.3 short name (RUNNER~1), and git prints the long form.
  const dir = path.join(fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'integrate tree-'))), 'slice-tree').replaceAll('\\', '/');
  git(work, 'worktree', 'add', '-q', '-b', 'slice/x-s1', dir, tip);
  t.after(() => {
    try { git(work, 'worktree', 'remove', '--force', dir); } catch { /* already gone */ }
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  });
  return dir;
}

const treesOn = (work, branch) => git(work, 'worktree', 'list', '--porcelain').split(/\r?\n/).filter((l) => l === `branch refs/heads/${branch}`).length;

test('an integrated slice\'s tree goes before its branch is deleted', (t) => {
  const { work, tip } = scratchRepos(t, 'origin');
  const dir = sliceTree(t, work, tip);

  const result = integrate('slice/x-s1', options(work, ghWith('MERGED', tip)));

  assert.equal(result.ok, true, result.line);
  assert.ok(result.line.endsWith(`; pushed; removed ${dir}; deleted slice/x-s1`), result.line);
  assert.equal(treesOn(work, 'slice/x-s1'), 0);
  assert.equal(fs.existsSync(dir), false);
});

test('a slice tree a live process holds is kept and named (L4)', (t) => {
  const { work, tip } = scratchRepos(t, 'origin');
  const dir = sliceTree(t, work, tip);

  const result = integrate('slice/x-s1', options(work, ghWith('MERGED', tip), { holder: (at) => (path.resolve(at) === path.resolve(dir) ? 4242 : null) }));

  assert.equal(result.ok, true, result.line);
  assert.ok(result.line.includes(`; pushed; kept live 4242 ${dir}`), result.line);
  assert.equal(fs.existsSync(dir), true, 'the held tree is intact');
});

test('a dirty slice tree is kept and named, the merge still pushed', (t) => {
  const { origin, work, tip } = scratchRepos(t, 'origin');
  const dir = sliceTree(t, work, tip);
  fs.writeFileSync(path.join(dir, 'scratch.txt'), 'mine\n');

  const result = integrate('slice/x-s1', options(work, ghWith('MERGED', tip)));

  assert.equal(result.ok, true, result.line);
  assert.ok(result.line.endsWith(`; pushed; kept dirty ${dir}; deleted slice/x-s1`), result.line);
  assert.ok(fs.existsSync(path.join(dir, 'scratch.txt')), 'the tree is intact');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), git(work, 'rev-parse', 'HEAD'), 'feat/x pushed');
});

test('a red integration removes no tree', (t) => {
  const { work, tip } = scratchRepos(t, 'origin');
  const dir = sliceTree(t, work, tip);

  const result = integrate('slice/x-s1', options(work, ghWith('MERGED', tip), { test: failing }));

  assert.equal(result.ok, false);
  assert.doesNotMatch(result.line, /; (removed|kept \w+) /);
  assert.equal(treesOn(work, 'slice/x-s1'), 1);
  assert.ok(fs.existsSync(dir));
});

test('a PR gh still reads open keeps the branch', (t) => {
  const { origin, work, tip } = scratchRepos(t, 'origin');

  const result = integrate('slice/x-s1', options(work, ghWith('OPEN', tip)));

  assert.equal(result.ok, true, result.line);
  assert.match(result.line, /; pushed; kept slice\/x-s1: PR #4 open$/);
  assert.ok(listed(origin).includes('slice/x-s1'), 'the slice is still on origin');
});

test('a red integration deletes nothing', (t) => {
  const { origin, work, tip } = scratchRepos(t, 'origin');
  const asked = [];

  const result = integrate('slice/x-s1', options(work, ghWith('MERGED', tip, asked), { test: failing }));

  assert.equal(result.ok, false);
  assert.doesNotMatch(result.line, /deleted|kept/);
  assert.ok(listed(origin).includes('slice/x-s1'), 'the slice is still on origin');
  assert.deepEqual(asked.filter((args) => !args[1]?.includes('/check-runs')), [], 'gh is not asked whether it merged');
});

test('a PR-less slice on the second remote is deleted by ancestry', (t) => {
  const { origin, second, work } = scratchRepos(t, 'second');

  const result = integrate('slice/x-s1', options(work, ghWith(null)));

  assert.equal(result.ok, true, result.line);
  assert.match(result.line, /; pushed; deleted slice\/x-s1$/);
  assert.ok(!listed(second).includes('slice/x-s1'), 'the second remote no longer lists the slice');
  assert.ok(listed(origin).includes('feat/x'), 'feat/x stays on origin');
});

test('--no-push deletes nothing', (t) => {
  const { origin, work, tip } = scratchRepos(t, 'origin');

  const result = integrate('slice/x-s1', options(work, ghWith('MERGED', tip), { push: false }));

  assert.equal(result.ok, true, result.line);
  assert.match(result.line, /; not pushed \(--no-push\)$/);
  assert.ok(listed(origin).includes('slice/x-s1'), 'the slice is still on origin');
});

test('local mode deletes nothing and asks gh nothing about a merge', (t) => {
  const { work, tip } = scratchRepos(t, 'none');
  const asked = [];

  const result = integrate('slice/x-s1', options(work, ghWith('MERGED', tip, asked)));

  assert.equal(result.ok, true, result.line);
  assert.match(result.line, /; pushed$/);
  assert.equal(git(work, 'rev-parse', 'slice/x-s1'), tip, 'the local slice is still there');
  assert.deepEqual(asked, []);
});

test('a feat/ branch integrated as a slice is never deleted', (t) => {
  const { origin, work, tip } = scratchRepos(t, 'origin');
  git(work, 'push', '-q', 'origin', `${tip}:refs/heads/feat/y`);

  const result = integrate('feat/y', options(work, ghWith(null)));

  assert.equal(result.ok, true, result.line);
  assert.match(result.line, /; pushed$/);
  assert.ok(listed(origin).includes('feat/y'), 'feat/y is still on origin');
});

test('a refused deletion keeps the slice and names why', (t) => {
  const { second, work } = scratchRepos(t, 'second');
  fs.writeFileSync(path.join(second, 'hooks', 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });

  const result = integrate('slice/x-s1', options(work, ghWith(null)));

  assert.equal(result.ok, true, result.line);
  assert.match(result.line, /; pushed; kept slice\/x-s1: git push second --delete failed: /);
  assert.ok(listed(second).includes('slice/x-s1'), 'the slice is still on the second remote');
});
