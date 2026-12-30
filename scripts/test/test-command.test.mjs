/**
 * The merge commands take no shell text on their command line (install-allow-land spec 6;
 * L9, L11): the test they run is the repository's own (`repo-tools.test.mjs`), else a named
 * refusal. Scratch repositories on a local bare origin; nothing is pushed.
 */

// The fixture seam imports fake-home.mjs first and gives every git below its identity.
import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runTests } from '../integrate.mjs';

function tmp(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pilot-test-command-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const PILOT = fileURLToPath(new URL('../../bin/pilot.mjs', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A clone on `feat/x` with `main`, `pilot` and `slice/a` on its bare origin, and no package.json. */
function scratch(t) {
  return gitFixture(t, 'test-command:scratch', buildScratch);
}

function buildScratch(root) {
  const { origin } = seed(root, [
    { branch: 'feat/x', files: {}, message: 'base' },
    { branch: 'slice/a', from: 'feat/x', files: { 'a.txt': 'a\n' }, message: 'the slice' },
  ], { main: 'feat/x', pilot: 'feat/x' });
  const work = path.join(root, 'work');
  // `-b` checks out feat/x tracking origin/feat/x; slice/a is on origin only.
  git(root, 'clone', '-q', '-b', 'feat/x', origin, work);
  return work;
}

const pilot = (cwd, ...args) => {
  const env = { ...process.env, PILOT_DECK_NO_OPEN: '1', PILOT_DECK_NO_START: '1', PILOT_DECK_PORT: '1' };
  const run = spawnSync(process.execPath, [PILOT, ...args], { cwd, encoding: 'utf8', env });
  return { code: run.status, out: run.stdout, err: run.stderr };
};

test('--test is a usage error', (t) => {
  const work = scratch(t);
  assert.deepEqual(pilot(work, 'land', '--test', 'x'), { code: 1, out: '', err: 'usage: pilot land [--signed <sha>]\n' });
  assert.deepEqual(pilot(work, 'sync', '--test', 'x'), { code: 1, out: '', err: 'usage: pilot sync\n' });
  assert.deepEqual(pilot(work, 'integrate', '--test', 'x'), {
    code: 1,
    out: '',
    err: 'usage: pilot integrate [<slice-branch>] [--no-push] [--trailer "<line>"]... [--dir <worktree>] | pilot integrate --trial [--dir <worktree>]\n',
  });
});

test('a selecting run takes no slot and passes none', (t) => {
  const dir = path.join(tmp(t, 'locks'), 'slots');
  fs.mkdirSync(dir);
  // Under `npm test` this process inherits the gate's slot: run as integrate outside any gate does.
  const inherited = process.env.PILOT_GATE_SLOT;
  delete process.env.PILOT_GATE_SLOT;
  t.after(() => inherited !== undefined && (process.env.PILOT_GATE_SLOT = inherited));
  const suite = path.join(tmp(t, 'suite'), 'suite.mjs');
  fs.writeFileSync(
    suite,
    [
      "import fs from 'node:fs';",
      'const free = fs.readdirSync(process.argv[2]).length === 0 && process.env.PILOT_GATE_SLOT === undefined;',
      'process.exit(free ? 0 : 9);',
    ].join('\n'),
  );
  const run = runTests(tmp(t, 'cwd'), `node "${suite}" "${dir}"`, { label: 'no-slot', home: tmp(t, 'home'), slots: { dir }, slot: false });
  assert.equal(run.status, 0, 'the suite saw no slot file and no PILOT_GATE_SLOT');
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('the scope reaches the caller', (t) => {
  const inherited = process.env.PILOT_GATE_SLOT;
  delete process.env.PILOT_GATE_SLOT;
  t.after(() => inherited !== undefined && (process.env.PILOT_GATE_SLOT = inherited));
  const home = tmp(t, 'home');
  const scoped = runTests(tmp(t, 'cwd'), 'node -e "console.log(\'selected 2 of 9 test files since abc1234\')"', { label: 'scoped', home, slot: false });
  assert.equal(scoped.scope, 'selected 2 of 9 test files since abc1234');
  const none = runTests(tmp(t, 'cwd'), 'node -e "console.log(1)"', { label: 'unscoped', home, slots: { dir: path.join(tmp(t, 'locks'), 'slots') } });
  assert.equal(none.scope, null, 'a run that prints no scope line answers null');
});

test('a repository whose tests are not known is a named refusal', (t) => {
  const work = scratch(t);
  const before = git(work, 'rev-parse', 'HEAD');
  assert.deepEqual(pilot(work, 'integrate', 'slice/a', '--no-push'), {
    code: 2,
    out: 'NOT integrated slice/a: pilot does not know how to test here; set git config pilot.test "<command>"\n',
    err: '',
  });
  assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'nothing merged');
});
