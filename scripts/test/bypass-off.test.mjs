/** bypass-opt-in S2 (spec 7): `pilot bypass` prints the state and `pilot bypass off` reverts it. All temp dirs. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { startArgs } from '../../deck/run-env.mjs';
import { main, setBypass } from '../bypass.mjs';
import { rulesRoot } from '../reach.mjs';
import { aRepo, aTemp, sha, theFile } from './bypass-fixture.mjs';

const NOTHING = { level: 'nothing', chosen: true };

/** Today's argv at reach `nothing` under `home`, written out word by word (S1 behaviour 2). */
const todays = (home) => ['--add-dir', rulesRoot({ home }), '--agent', 'pilot:pilot', '--settings', path.join(home, '.claude', 'pilot', 'start-settings.json')];

/** Runs `main` with its output captured; an agent's caller by default: no terminal, inside Claude Code. */
const runMain = (argv, { cwd, home, isTTY = false, env = { CLAUDECODE: '1' } }) => {
  let out = '';
  let err = '';
  const code = main(argv, { cwd, home, isTTY, env, out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
};

test("`off` reverts an opted-in repo to today's argv, without a terminal, and keeps the other repo's opt-in", (t) => {
  const home = aTemp(t, 'pilot-bypass-off-home-');
  const repo = aRepo(t);
  const other = aRepo(t);
  setBypass(repo, true, { home });
  setBypass(other, true, { home });

  const off = runMain(['off'], { cwd: path.join(repo, 'sub'), home });

  assert.deepEqual(off, { code: 0, out: 'off\n', err: '' });
  assert.deepEqual(startArgs(NOTHING, { home, env: {}, repo }), todays(home));
  assert.deepEqual(startArgs(NOTHING, { home, env: {}, repo: other }).slice(-2), ['--permission-mode', 'bypassPermissions']);
});

test('`off` on a repo that is not opted in writes nothing: no file stays no file, a file stays byte-identical', (t) => {
  const home = aTemp(t, 'pilot-bypass-off-home-');
  const repo = aRepo(t);
  const other = aRepo(t);

  assert.deepEqual(runMain(['off'], { cwd: repo, home }), { code: 0, out: 'off\n', err: '' });
  assert.equal(fs.existsSync(theFile(home)), false);
  setBypass(other, true, { home });
  const before = sha(theFile(home));
  assert.equal(runMain(['off'], { cwd: repo, home }).code, 0);
  assert.equal(sha(theFile(home)), before);
});

test('`off` outside a repository exits 1 and writes nothing', (t) => {
  const home = aTemp(t, 'pilot-bypass-off-home-');
  const plain = aTemp(t, 'pilot-bypass-off-plain-');

  const outside = runMain(['off'], { cwd: plain, home });

  assert.equal(outside.code, 1);
  assert.match(outside.err, /not inside a git repository/);
  assert.equal(fs.existsSync(theFile(home)), false);
});

test('no argument prints the state: `on` for an opted-in repo, `off` for another and outside a repo, and writes nothing', (t) => {
  const home = aTemp(t, 'pilot-bypass-off-home-');
  const repo = aRepo(t);
  const other = aRepo(t);
  const plain = aTemp(t, 'pilot-bypass-off-plain-');

  assert.deepEqual(runMain([], { cwd: repo, home }), { code: 0, out: 'off\n', err: '' }, 'no file');
  setBypass(repo, true, { home });
  const before = sha(theFile(home));

  assert.deepEqual(runMain([], { cwd: path.join(repo, 'sub'), home }), { code: 0, out: 'on\n', err: '' });
  assert.deepEqual(runMain([], { cwd: other, home }), { code: 0, out: 'off\n', err: '' });
  assert.deepEqual(runMain([], { cwd: plain, home }), { code: 0, out: 'off\n', err: '' });
  assert.equal(sha(theFile(home)), before);
});
