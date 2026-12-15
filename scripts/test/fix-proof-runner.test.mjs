/**
 * A Fix claim proved under the repository's own runner (gate-tooling S1; spec 1, 2; L3, L10; A1, A2):
 * `git config pilot.fixproof "<cmd> [{file}]"` names the Proof command, spawned by argv with no shell;
 * unset, the proof is `node --test -- <file>` as before.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { integrate } = await import('../integrate.mjs');
const { githubHost } = await import('../../deck/host-github.mjs');
const { ACCEPTED } = await import('../fix-proof.mjs');
const TAIL = `; ${ACCEPTED}; nothing merged or pushed`;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const CHECK = 'gate (ubuntu-latest)';
// A vitest-style runner: it reads `expected = <n>` from the file it is given, wants lib's value to
// match, and leaves ran.txt behind. `node --test` runs the same files as modules with no test: green.
const RUNNER = [
  "import fs from 'node:fs';",
  "import { value } from './lib.mjs';",
  "fs.writeFileSync('ran.txt', process.argv[2]);",
  "const want = Number(/expected = (\\d+)/.exec(fs.readFileSync(process.argv[2], 'utf8'))?.[1]);",
  'process.exit(value === want ? 0 : 1);',
  '',
].join('\n');
const EXPECTS_2 = 'export const expected = 2;\n';

/** A bare origin and a clone on the red `feat/x`, whose tests want 2 where lib.mjs has 1; `slice/fix` repairs lib.mjs. */
function scratchRepos(t) {
  return gitFixture(t, 'fix-proof-runner:scratchRepos', (root) => {
    const work = path.join(root, 'work');
    const files = { 'lib.mjs': 'export const value = 1;\n', 'runner.mjs': RUNNER, 'test/a.test.mjs': EXPECTS_2, 'e2e/x.spec.ts': EXPECTS_2, 'test/a b.test.mjs': EXPECTS_2, 'test/a;b.test.mjs': EXPECTS_2 };
    const { origin, sha } = seed(root, [
      { branch: 'feat/x', files, message: 'base' },
      { branch: 'slice/fix', files: { 'lib.mjs': 'export const value = 2;\n' }, message: 'the fix' },
    ], { main: 'feat/x', pilot: 'feat/x' });
    git(root, 'clone', '-q', '-b', 'feat/x', origin, work);
    return { origin, work, tip: sha['feat/x'] };
  });
}

const passing = `node -e "console.log('ℹ pass 3'); console.log('ℹ fail 0')"`;
const red = { ...githubHost((args) => (args[0] === 'pr' ? '[]' : 'me\n')), checks: () => [{ name: CHECK, outcome: 'fail' }] };
const fix = (work, file) => integrate('slice/fix', { cwd: work, test: passing, install: () => {}, host: red, trailers: [`Fixes: ${CHECK}: ${file}`] });
const configure = (work, command) => git(work, 'config', '--local', 'pilot.fixproof', command);

test('a configured runner proves a fix node --test cannot', (t) => {
  const { origin, work, tip } = scratchRepos(t);
  const tip7 = tip.slice(0, 7);
  // A runner named only through an include is not the repository's own config: unset still.
  const included = path.join(path.dirname(work), 'included.gitconfig');
  fs.writeFileSync(included, '[pilot]\n\tfixproof = node runner.mjs {file}\n');
  git(work, 'config', '--local', 'include.path', included);
  assert.equal(git(work, 'config', '--get', 'pilot.fixproof'), 'node runner.mjs {file}', 'the include is read by a plain git config');

  const unset = fix(work, 'test/a.test.mjs');
  assert.equal(unset.line, `NOT integrated slice/fix: Fixes: test/a.test.mjs passes at ${tip7}${TAIL}`);
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');

  configure(work, 'node runner.mjs {file}');
  const set = fix(work, 'test/a.test.mjs');
  assert.equal(set.ok, true, set.line);
  assert.ok(set.line.endsWith(`; fixes ${CHECK} (test/a.test.mjs red at ${tip7}, green on merge)`), set.line);
  assert.equal(git(origin, 'rev-parse', 'feat/x'), git(work, 'rev-parse', 'HEAD'), "origin's feat moved");
});

test('a spec file is a test file only once configured', (t) => {
  const { origin, work, tip } = scratchRepos(t);

  const unset = fix(work, 'e2e/x.spec.ts');
  assert.equal(unset.line, `NOT integrated slice/fix: Fixes: e2e/x.spec.ts is not a test file${TAIL}`);
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');

  configure(work, 'node runner.mjs {file}');
  const set = fix(work, 'e2e/x.spec.ts');
  assert.equal(set.ok, true, set.line);
  assert.ok(set.line.endsWith(`; fixes ${CHECK} (e2e/x.spec.ts red at ${tip.slice(0, 7)}, green on merge)`), set.line);
});

test('a path outside the safe charset is refused before any process', (t) => {
  const { origin, work, tip } = scratchRepos(t);
  configure(work, 'node runner.mjs {file}');

  for (const file of ['test/a b.test.mjs', 'test/a;b.test.mjs']) {
    const result = fix(work, file);
    assert.equal(result.line, `NOT integrated slice/fix: Fixes: ${file} holds a character outside [A-Za-z0-9._/@+-]${TAIL}`);
  }
  // In the charset, but a runner may read a leading @ as a response file.
  assert.equal(fix(work, '@a.test.mjs').line, `NOT integrated slice/fix: Fixes: @a.test.mjs starts with @${TAIL}`);
  assert.equal(fs.existsSync(path.join(work, 'ran.txt')), false, 'the runner never ran');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');
});

test('a runner that cannot start proves nothing', (t) => {
  const { origin, work, tip } = scratchRepos(t);
  configure(work, 'nonexistent-bin {file}');

  const result = fix(work, 'test/a.test.mjs');

  assert.equal(result.ok, false);
  assert.equal(result.line, `NOT integrated slice/fix: Fixes: the proof command nonexistent-bin did not start (ENOENT)${TAIL}`);
  assert.equal(git(work, 'rev-parse', 'HEAD'), tip, 'nothing merged');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');
});
