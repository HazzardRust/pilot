/** bypass-opt-in S1: the opt-in is keyed by toplevel (spec 3), and only a user at a terminal sets it (spec 8). All temp dirs. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { isBypassed, main, setBypass } from '../bypass.mjs';
import { aRepo, aTemp, sha, theFile } from './bypass-fixture.mjs';

const PILOT = path.resolve(import.meta.dirname, '..', '..', 'bin', 'pilot.mjs');

/** Runs `main` with its output captured. */
const runMain = (argv, io) => {
  let out = '';
  let err = '';
  const code = main(argv, { ...io, out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
};

test('the key is the toplevel: a subdirectory of an opted-in repo is bypassed, another repo and a plain directory are not', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const repo = aRepo(t);
  const other = aRepo(t);
  const plain = aTemp(t, 'pilot-bypass-plain-');

  setBypass(repo, true, { home });

  assert.equal(isBypassed(path.join(repo, 'sub', 'deeper'), { home }), true);
  assert.equal(isBypassed(other, { home }), false);
  assert.equal(isBypassed(plain, { home }), false);
});

test('an unreadable or missing opt-in file is no opt-in', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const repo = aRepo(t);

  assert.equal(isBypassed(repo, { home }), false, 'no file');
  fs.mkdirSync(path.dirname(theFile(home)), { recursive: true });
  fs.writeFileSync(theFile(home), '{ not json');
  assert.equal(isBypassed(repo, { home }), false, 'not JSON');
  fs.writeFileSync(theFile(home), JSON.stringify({ repos: 'everything' }));
  assert.equal(isBypassed(repo, { home }), false, 'repos not a list');
});

test('setBypass refuses a directory outside a repository and writes nothing', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const plain = aTemp(t, 'pilot-bypass-plain-');

  assert.throws(() => setBypass(plain, true, { home }), /not inside a git repository/);
  assert.equal(fs.existsSync(theFile(home)), false);
});

test('an agent cannot opt in: no terminal, or a terminal inside Claude Code, exits 2 and leaves the file byte-identical', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const repo = aRepo(t);
  const other = aRepo(t);
  const agents = () => [
    runMain(['on'], { cwd: repo, home, isTTY: false, env: {} }),
    runMain(['on'], { cwd: repo, home, isTTY: true, env: { CLAUDECODE: '1' } }),
    runMain(['on'], { cwd: repo, home, isTTY: true, env: { CLAUDECODE: '' } }),
  ];

  // With no file yet, none is created; with one, it is left byte-identical.
  assert.deepEqual(agents().map((r) => r.code), [2, 2, 2]);
  assert.equal(fs.existsSync(theFile(home)), false);
  setBypass(other, true, { home });
  const before = sha(theFile(home));

  assert.deepEqual(agents().map((r) => r.code), [2, 2, 2]);
  assert.equal(sha(theFile(home)), before);
  assert.equal(isBypassed(repo, { home }), false);
});

test('`pilot bypass on` run with piped stdio and no CLAUDECODE reads no terminal: exit 2, no file', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const repo = aRepo(t);
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.CLAUDECODE;

  const r = spawnSync(process.execPath, [PILOT, 'bypass', 'on'], { cwd: repo, env, stdio: 'pipe', encoding: 'utf8', windowsHide: true });

  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /an agent cannot opt a repository in/);
  assert.equal(fs.existsSync(theFile(home)), false);
});

test('a user at a terminal opts in: `on` printed, exit 0, the repo bypassed', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const repo = aRepo(t);

  runMain(['on'], { cwd: repo, home, isTTY: true, env: {} });
  const { code, out } = runMain(['on'], { cwd: path.join(repo, 'sub'), home, isTTY: true, env: {} });

  assert.equal(code, 0);
  assert.equal(out, 'on\n');
  assert.equal(isBypassed(repo, { home }), true);
  const { repos } = JSON.parse(fs.readFileSync(theFile(home), 'utf8'));
  assert.equal(repos.length, 1, 'twice, from the toplevel and a subdirectory, is one record');
  assert.equal(typeof repos[0].at, 'string');
});

test('`on` outside a repository exits 1 and writes nothing; an unknown word exits 2', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const plain = aTemp(t, 'pilot-bypass-plain-');

  const outside = runMain(['on'], { cwd: plain, home, isTTY: true, env: {} });
  const unknown = runMain(['sideways'], { cwd: plain, home, isTTY: true, env: {} });

  assert.equal(outside.code, 1);
  assert.match(outside.err, /not inside a git repository/);
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /usage: pilot bypass on/);
  assert.equal(fs.existsSync(theFile(home)), false);
});
