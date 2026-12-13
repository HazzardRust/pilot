/**
 * A landing brings main into the pilot branch first (land-pulls-main spec 1, 4, 6). Every case runs
 * against a scratch bare origin and clones of it, with `gh` faked; nothing here reaches a real remote.
 */

import { git, commitFile, isAncestor, merges, repos, passing, fakeGh, mainSays, land } from './lib/land-repos.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

const red = 'node -e "process.exit(1)"';

/** Origin's main one commit ahead of its pilot, pushed from the seed clone as a hotfix would be. */
function mainAhead(seed) {
  commitFile(seed, 'hotfix.txt', 'hotfix\n', 'hotfix on main');
  git(seed, 'push', '-q', 'origin', 'main');
}

test('main one commit ahead lands under the feature', (t) => {
  const { origin, seed, gitIn, x } = repos(t, 'x');
  mainAhead(seed);

  const { code, out } = mainSays([], { cwd: x, git: gitIn(x), host: fakeGh().host, test: passing });

  assert.equal(code, 0, out);
  assert.ok(isAncestor(origin, 'main', 'pilot'), 'origin/main is in origin/pilot');
  const subjects = merges(origin, 'pilot').map((line) => line.split(' ').slice(0, 4).join(' '));
  assert.deepEqual(subjects.slice(0, 2), ['Merge feat/x into pilot', 'Merge main into pilot']);
  const synced = out.indexOf('synced pilot ');
  assert.ok(synced >= 0, out);
  assert.ok(synced < out.indexOf('landed feat/x on pilot'), `the synced line is above the landed line:\n${out}`);
});

test('a red main merge stops the landing', (t) => {
  const { origin, seed, gitIn, x } = repos(t, 'x');
  mainAhead(seed);
  // A feature commit not yet on origin: the refusal must push nothing of the feature either.
  commitFile(x, 'x2.txt', 'x2\n', 'feature moves');
  const [before, featBefore] = git(origin, 'rev-parse', 'pilot', 'feat/x').split('\n');

  const { code, out } = mainSays([], { cwd: x, git: gitIn(x), host: fakeGh().host, test: red });

  assert.equal(code, 1, out);
  assert.match(out, /^NOT landed: main@[0-9a-f]{7}/m);
  const [pilotNow, featNow] = git(origin, 'rev-parse', 'pilot', 'feat/x').split('\n');
  assert.equal(pilotNow, before, 'origin pilot unmoved');
  assert.equal(featNow, featBefore, 'origin feat/x unmoved');
});

test("a run remote's pilot that moved since its last fetch takes main fresh", (t) => {
  const { origin, seed, gitIn, x } = repos(t, 'x');
  const second = path.join(path.dirname(x), 'second.git');
  git(path.dirname(x), 'init', '-q', '--bare', '-b', 'main', second);
  git(x, 'remote', 'add', 'second', second);
  git(x, 'config', 'pilot.remote', 'second');
  git(x, 'push', '-q', 'second', 'origin/pilot:refs/heads/pilot');
  git(x, 'fetch', '-q', 'second');
  // Another session moves second's pilot after this worktree last fetched it.
  commitFile(seed, 'elsewhere.txt', 'elsewhere\n', 'another landing');
  git(seed, 'push', '-q', second, 'HEAD:refs/heads/pilot');
  git(seed, 'reset', '-q', '--hard', 'HEAD~1');
  mainAhead(seed);

  const { code, out } = mainSays([], { cwd: x, git: gitIn(x), host: fakeGh().host, test: passing });

  assert.equal(code, 0, out);
  assert.ok(isAncestor(second, git(origin, 'rev-parse', 'main'), 'pilot'), "main is in second's pilot");
});

test('a contained main changes nothing', (t) => {
  const { origin, gitIn, x } = repos(t, 'x');
  const [before, tip] = git(origin, 'rev-parse', 'pilot', 'feat/x').split('\n');

  const result = land({ cwd: x, git: gitIn(x), host: fakeGh().host, test: passing });

  assert.equal(result.synced, '');
  assert.equal(git(origin, 'log', '-1', '--format=%P', 'pilot'), `${before} ${tip}`);
});
