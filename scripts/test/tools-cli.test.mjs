/** `pilot tools` (repo-tools spec 10, E12): the printed commands and where each came from, and nothing run. */

import { scratch } from './lib/scratch.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { toolRows } from '../tools-cli.mjs';

const PILOT = fileURLToPath(new URL('../../bin/pilot.mjs', import.meta.url));

/** A git repository holding `files`, with `settings` in its own config. */
function repository(t, files, settings = {}) {
  const dir = scratch(t);
  const git = (...args) => execFileSync('git', args, { cwd: dir });
  git('init', '-q');
  for (const [key, value] of Object.entries(settings)) git('config', key, value);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}
const lines = (cwd) => toolRows(cwd).map(({ name, text }) => `${name}: ${text}`);

test('a known repository gets its three lines, from a folder inside it too', (t) => {
  const dir = repository(t, { 'package.json': '{"scripts":{"test":"node --test"}}', 'pnpm-lock.yaml': '' });
  fs.mkdirSync(path.join(dir, 'sub'));
  const three = [
    'install: pnpm install --frozen-lockfile (pnpm-lock.yaml)',
    'test: pnpm test (package.json)',
    'one test file: pnpm test "<file>" (package.json)',
  ];
  assert.deepEqual(lines(dir), three);
  assert.deepEqual(lines(path.join(dir, 'sub')), three);
});

test('an unknown repository is told the setting to make', (t) => {
  const rows = toolRows(repository(t, { 'app.py': '' }));
  assert.deepEqual(rows.map(({ missing }) => missing), [false, true, true]);
  assert.deepEqual(rows.map(({ text }) => text), [
    'nothing to install',
    'not known; pilot does not know how to test here; set git config pilot.test "<command>"',
    'not known; pilot does not know how to run one test file here; set git config pilot.test-file "<command>"',
  ]);
});

test('a setting is printed as it is written, for the shell of whoever runs it', (t) => {
  const dir = repository(t, {}, { 'pilot.install': './gradlew deps', 'pilot.test': './gradlew test', 'pilot.test-file': './one' });
  assert.deepEqual(lines(dir), ['install: ./gradlew deps (pilot.install)', 'test: ./gradlew test (pilot.test)', 'one test file: ./one "<file>" (pilot.test-file)']);
});

test("a setting's token is withheld", (t) => {
  const token = `ghp_${'a1'.repeat(18)}`;
  const settings = Object.fromEntries(['install', 'test', 'test-file'].map((key) => [`pilot.${key}`, `run --with ${token}`]));
  const said = lines(repository(t, {}, settings));
  assert.ok(!said.join().includes(token), 'the token is printed nowhere');
  assert.deepEqual(said.map((line) => /pilot\.[a-z-]+(?=, its text withheld)/.exec(line)?.[0]), Object.keys(settings));
});

test('the command prints and runs nothing; an argument exits 2, outside a repository 1', (t) => {
  const pilot = (cwd, ...args) => spawnSync(process.execPath, [PILOT, 'tools', ...args], { cwd, encoding: 'utf8', windowsHide: true });
  const ran = `node -e "require('fs').writeFileSync('ran','')"`;
  const dir = repository(t, {}, { 'pilot.install': ran, 'pilot.test': ran, 'pilot.test-file': ran });
  const printed = pilot(dir);
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stdout, `install: ${ran} (pilot.install)\ntest: ${ran} (pilot.test)\none test file: ${ran} "<file>" (pilot.test-file)\n`);
  assert.equal(pilot(dir, 'x.test.mjs').status, 2);
  assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
  assert.equal(pilot(scratch(t)).status, 1);
});
