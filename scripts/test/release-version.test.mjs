/** `npm run release` against a throwaway origin: what it pushes, what it refuses, and that the checkout is left alone. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import './lib/git-fixture.mjs';
import { nextVersion, releaseVersion } from '../release-version.mjs';

// The suite names one for every test; these read the fixture's own `pilot.branch`.
delete process.env.PILOT_BRANCH;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function repo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [origin, cwd] = [path.join(dir, 'origin.git'), path.join(dir, 'work')];
  git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  git(dir, 'clone', '-q', origin, cwd);
  git(cwd, 'checkout', '-q', '-B', 'main');
  fs.mkdirSync(path.join(cwd, '.claude-plugin'));
  const carry = { name: 'x', version: '1.2.3' };
  const write = (file, value) => fs.writeFileSync(path.join(cwd, file), `${JSON.stringify(value, null, 2)}\n`);
  write('package.json', carry);
  write('.claude-plugin/plugin.json', carry);
  write('package-lock.json', { ...carry, packages: { '': carry } });
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', 'one');
  git(cwd, 'push', '-q', 'origin', 'main', 'main:me-pilot');
  git(cwd, 'config', 'pilot.branch', 'me-pilot');
  return { origin, cwd };
}

test('the next version is the next patch unless a part or a higher version is named', () => {
  assert.equal(nextVersion('0.9.20'), '0.9.21');
  assert.equal(nextVersion('0.9.20', 'minor'), '0.10.0');
  assert.equal(nextVersion('0.9.20', 'major'), '1.0.0');
  assert.equal(nextVersion('0.9.20', '0.10.0'), '0.10.0');
  for (const bad of ['0.9.20', '0.9.19', '0.8.99', '1.2', 'v1.0.0', '']) assert.throws(() => nextVersion('0.9.20', bad));
});

test('a release is one commit of the version files on the pilot branch, and the checkout is left as it was', (t) => {
  const { origin, cwd } = repo(t);
  fs.writeFileSync(path.join(cwd, 'package.json'), 'unsaved work\n');
  const tip = git(origin, 'rev-parse', 'me-pilot');

  const done = releaseVersion({ cwd });

  assert.deepEqual([done.from, done.version, done.branch], ['1.2.3', '1.2.4', 'me-pilot']);
  assert.equal(git(origin, 'rev-parse', 'me-pilot^'), tip);
  assert.equal(git(origin, 'diff', '--name-only', 'me-pilot^', 'me-pilot'), '.claude-plugin/plugin.json\npackage-lock.json\npackage.json');
  assert.equal(JSON.parse(git(origin, 'show', 'me-pilot:.claude-plugin/plugin.json')).version, '1.2.4');
  assert.equal(git(origin, 'rev-parse', 'main'), tip, 'main is not pushed');
  assert.equal(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'), 'unsaved work\n');
  assert.equal(git(cwd, 'worktree', 'list').split('\n').length, 1);
});

test('a refused push releases nothing and leaves no worktree', (t) => {
  const { origin, cwd } = repo(t);
  const tip = git(origin, 'rev-parse', 'me-pilot');
  const hook = path.join(origin, 'hooks', 'pre-receive');
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.throws(() => releaseVersion({ cwd }));
  assert.equal(git(origin, 'rev-parse', 'me-pilot'), tip);
  assert.equal(git(cwd, 'worktree', 'list').split('\n').length, 1);
});
