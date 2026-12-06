/**
 * A landing brings main into the pilot branch first (land-pulls-main spec 1, 4, 6). Every case runs
 * against a scratch bare origin and clones of it, with `gh` faked; nothing here reaches a real remote.
 */

import { git, commitFile, isAncestor, merges, repos, passing, fakeGh, mainSays, land } from './lib/land-repos.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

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
  const before = git(origin, 'rev-parse', 'pilot');

  const { code, out } = mainSays([], { cwd: x, git: gitIn(x), host: fakeGh().host, test: red });

  assert.equal(code, 1, out);
  assert.match(out, /^NOT landed: main@[0-9a-f]{7}/m);
  assert.equal(git(origin, 'rev-parse', 'pilot'), before, 'origin pilot unmoved');
});

test('a contained main changes nothing', (t) => {
  const { origin, gitIn, x } = repos(t, 'x');
  const [before, tip] = git(origin, 'rev-parse', 'pilot', 'feat/x').split('\n');

  const result = land({ cwd: x, git: gitIn(x), host: fakeGh().host, test: passing });

  assert.equal(result.synced, '');
  assert.equal(git(origin, 'log', '-1', '--format=%P', 'pilot'), `${before} ${tip}`);
});
