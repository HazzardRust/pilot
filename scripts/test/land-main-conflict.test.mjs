/**
 * A main conflict stops the landing for the lander, who lands it again (land-pulls-main spec 2, 3, 5). Every case
 * runs against a scratch bare origin and clones of it, with `gh` faked; nothing here reaches a real remote.
 */

import { git, commitFile, isAncestor, repos, passing, fakeGh, mainSays } from './lib/land-repos.mjs';
import { LANDER_LINE } from '../merge-generated.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/** Origin's pilot and main each change `shared.txt` their own way, as a pilot fix and a hotfix on main would. */
function mainConflicts(seed) {
  git(seed, 'checkout', '-q', '-b', 'onpilot', 'origin/pilot');
  commitFile(seed, 'shared.txt', 'pilot\n', 'fix on pilot');
  git(seed, 'push', '-q', 'origin', 'onpilot:pilot');
  git(seed, 'checkout', '-q', 'main');
  commitFile(seed, 'shared.txt', 'main\n', 'hotfix on main');
  git(seed, 'push', '-q', 'origin', 'main');
}

const tips = (origin) => git(origin, 'rev-parse', 'pilot', 'feat/x').split('\n');
const lastLine = (out) => out.trimEnd().split('\n').at(-1);

test('a main conflict pushes nothing', (t) => {
  const { origin, seed, gitIn, x } = repos(t, 'x');
  mainConflicts(seed);
  // A feature commit not yet on origin: the conflict must push nothing of the feature either.
  commitFile(x, 'x2.txt', 'x2\n', 'feature moves');
  const before = tips(origin);

  const { code, out } = mainSays([], { cwd: x, git: gitIn(x), host: fakeGh().host, test: passing });

  assert.equal(code, 3, out);
  assert.match(lastLine(out), /^NOT landed: main@[0-9a-f]{7} conflicts with pilot in shared\.txt; the lander resolves in .+-sync$/);
  assert.deepEqual(tips(origin), before, "origin's pilot and feat/x unmoved");
});

test('the deck parses the line', (t) => {
  const { seed, gitIn, x } = repos(t, 'x');
  mainConflicts(seed);

  const { code, out } = mainSays([], { cwd: x, git: gitIn(x), host: fakeGh().host, test: passing });

  assert.equal(code, 3, out);
  assert.equal(path.resolve(LANDER_LINE.exec(lastLine(out))?.[1] ?? ''), path.resolve(`${x}-sync`));
});

test('land again resumes the resolution', (t) => {
  const { origin, seed, gitIn, x } = repos(t, 'x');
  mainConflicts(seed);
  const first = mainSays([], { cwd: x, git: gitIn(x), host: fakeGh().host, test: passing });
  assert.equal(first.code, 3, first.out);
  const dir = `${x}-sync`;
  // The lander's resolution: both sides kept, committed in the kept dir.
  fs.writeFileSync(path.join(dir, 'shared.txt'), 'pilot\nmain\n');
  git(dir, 'add', 'shared.txt');
  git(dir, 'commit', '-q', '--no-edit');

  const { code, out } = mainSays([], { cwd: x, git: gitIn(x), host: fakeGh().host, test: passing });

  assert.equal(code, 0, out);
  assert.ok(isAncestor(origin, 'main', 'pilot'), 'origin/pilot holds main');
  assert.ok(isAncestor(origin, 'feat/x', 'pilot'), 'origin/pilot holds the feature');
  assert.equal(fs.existsSync(dir), false, `${dir} is gone`);
});

test('a feature failure keeps main', (t) => {
  const { origin, seed, gitIn, x } = repos(t, 'x');
  commitFile(seed, 'hotfix.txt', 'hotfix\n', 'hotfix on main');
  git(seed, 'push', '-q', 'origin', 'main');
  // Green on main's merge, red once the feature's file is in the tree.
  const redOnFeature = `node -e "process.exit(require('fs').existsSync('x.txt') ? 1 : 0)"`;

  const { code, out } = mainSays([], { cwd: x, git: gitIn(x), host: fakeGh().host, test: redOnFeature });

  assert.equal(code, 1, out);
  assert.ok(isAncestor(origin, 'main', 'pilot'), 'origin/pilot keeps main');
  assert.equal(isAncestor(origin, 'feat/x', 'pilot'), false, 'origin/pilot lacks the feature');
  const synced = out.indexOf('synced pilot ');
  assert.ok(synced >= 0 && synced < out.indexOf('NOT landed'), `the synced line is above NOT landed:\n${out}`);
});
