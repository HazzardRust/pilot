/**
 * bypass-opt-in S1: the opt-in is keyed by the repository's toplevel (spec 3, A1), and only a user at
 * an interactive terminal can set it (spec 8, A2). Every home and repository here is a temp directory.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { BYPASS_FILE, isBypassed, main, setBypass } from '../bypass.mjs';

/** A temp directory of the test's own, removed after it. */
const aTemp = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** A real git repository with one subdirectory, removed after the test. */
const aRepo = (t) => {
  const dir = aTemp(t, 'pilot-bypass-repo-');
  const init = spawnSync('git', ['init', '-q', dir], { encoding: 'utf8', windowsHide: true });
  assert.equal(init.status, 0, init.stderr);
  fs.mkdirSync(path.join(dir, 'sub', 'deeper'), { recursive: true });
  return dir;
};

const theFile = (home) => path.join(home, '.claude', 'pilot', BYPASS_FILE);
const sha = (file) => (fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'absent');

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
  assert.equal(isBypassed(repo, { home }), true);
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
  setBypass(other, true, { home });
  const before = sha(theFile(home));

  const piped = runMain(['on'], { cwd: repo, home, isTTY: false, env: {} });
  const inClaude = runMain(['on'], { cwd: repo, home, isTTY: true, env: { CLAUDECODE: '1' } });
  const emptyMarker = runMain(['on'], { cwd: repo, home, isTTY: true, env: { CLAUDECODE: '' } });

  assert.equal(piped.code, 2);
  assert.equal(inClaude.code, 2);
  assert.equal(emptyMarker.code, 2);
  assert.match(piped.err, /terminal/);
  assert.equal(sha(theFile(home)), before);
  assert.equal(isBypassed(repo, { home }), false);
});

test('an agent cannot opt in where no opt-in file exists yet: none is created', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const repo = aRepo(t);

  assert.equal(runMain(['on'], { cwd: repo, home, isTTY: false, env: {} }).code, 2);
  assert.equal(runMain(['on'], { cwd: repo, home, isTTY: true, env: { CLAUDECODE: '1' } }).code, 2);
  assert.equal(fs.existsSync(theFile(home)), false);
});

test('a user at a terminal opts in: `on` printed, exit 0, the repo bypassed', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const repo = aRepo(t);

  const { code, out } = runMain(['on'], { cwd: path.join(repo, 'sub'), home, isTTY: true, env: {} });

  assert.equal(code, 0);
  assert.equal(out, 'on\n');
  assert.equal(isBypassed(repo, { home }), true);
  const { repos } = JSON.parse(fs.readFileSync(theFile(home), 'utf8'));
  assert.equal(repos.length, 1);
  assert.equal(typeof repos[0].at, 'string');
});

test('opting in twice keeps one record', (t) => {
  const home = aTemp(t, 'pilot-bypass-home-');
  const repo = aRepo(t);

  runMain(['on'], { cwd: repo, home, isTTY: true, env: {} });
  runMain(['on'], { cwd: path.join(repo, 'sub'), home, isTTY: true, env: {} });

  assert.equal(JSON.parse(fs.readFileSync(theFile(home), 'utf8')).repos.length, 1);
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
