/**
 * A failed install says why (landing-fixes S4, spec 9): the tool's own reason in one line, never `Command failed`,
 * read from the real npm, and the same words on a landing that then runs no test.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { repos, land, fakeGh, git, commitFile } from './lib/land-repos.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { installPackages } from '../install-packages.mjs';

/** A package whose lock file misses its one dependency, a folder, so `npm ci` refuses it with no registry. */
const OUT_OF_STEP = {
  'package.json': `${JSON.stringify({ name: 'fixture', version: '1.0.0', dependencies: { dep: 'file:./dep' } })}\n`,
  'dep/package.json': `${JSON.stringify({ name: 'dep', version: '1.0.0' })}\n`,
  'package-lock.json': `${JSON.stringify({ name: 'fixture', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'fixture', version: '1.0.0' } } })}\n`,
};

/** A repository whose own `pilot.install` runs `source`, a script that stands in for a package manager. */
const installing = (t, source) => {
  const dir = gitFixture(t, 'install-reason:own', (at) => {
    git(at, 'init', '-q');
    git(at, 'config', 'pilot.install', 'node install.cjs');
    return { at };
  }).at;
  fs.writeFileSync(path.join(dir, 'install.cjs'), source);
  return dir;
};
const messageOf = (run) => {
  try {
    run();
  } catch (err) {
    return err.message;
  }
  return assert.fail('the install did not throw');
};

test("the reason is the tool's own", (t) => {
  const { at } = gitFixture(t, 'install-reason:npm', (dir) => {
    for (const [file, text] of Object.entries(OUT_OF_STEP)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
    return { at: dir };
  });

  const message = messageOf(() => installPackages(at));

  assert.match(message, /^npm ci exited 1: /);
  assert.match(message, /package-lock\.json/);
  assert.doesNotMatch(message, /Command failed|npm error|\n/);
});

test('a landing says it too, and runs no test', (t) => {
  const { gitIn, a: work } = repos(t, 'a');
  fs.mkdirSync(path.join(work, 'dep'));
  for (const [file, text] of Object.entries(OUT_OF_STEP)) commitFile(work, file, text, file);
  git(work, 'push', '-q', 'origin', 'feat/a');
  const pilot = git(work, 'ls-remote', 'origin', 'refs/heads/pilot');
  const ran = path.join(path.dirname(work), 'ran.txt');
  const { host } = fakeGh([{ number: 7, headRefName: 'feat/a' }]);

  const message = messageOf(() => land({ cwd: work, git: gitIn(work), host, test: `echo ran> "${ran}"` }));

  assert.match(message, /^NOT landed: the install failed \(npm ci exited 1: .*package-lock\.json/);
  assert.equal(fs.existsSync(ran), false, 'no test ran');
  assert.equal(git(work, 'ls-remote', 'origin', 'refs/heads/pilot'), pilot);
});

test('a credential in the reason is not repeated', (t) => {
  // Joined here, so no credential shape stands in this file.
  const secret = ['ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('_');
  const dir = installing(t, `console.error('refused for ${secret}'); process.exit(4);`);

  assert.equal(messageOf(() => installPackages(dir)), 'node install.cjs exited 4: its output was withheld');
});

test('a reason past 300 characters is cut to 300, on one line', (t) => {
  const dir = installing(t, `console.error('x '.repeat(400) + '\\nsecond'); process.exit(1);`);

  const reason = messageOf(() => installPackages(dir)).slice('node install.cjs exited 1: '.length);

  assert.equal(reason.length, 300);
  assert.match(reason, /^x x .*…$/);
});

test('a tool that prints its reason on stdout only, as pnpm does, is still quoted, and one that prints nothing says so', (t) => {
  // Captured from pnpm 9.1.0 `install --frozen-lockfile`, stderr empty.
  const pnpm = ' ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with "frozen-lockfile" because pnpm-lock.yaml is not up to date with package.json';
  const says = installing(t, `console.log('Scope: all 2 workspace projects'); console.log(${JSON.stringify(pnpm)}); process.exit(1);`);
  assert.equal(messageOf(() => installPackages(says)), `node install.cjs exited 1: ${pnpm.trim()}`);

  fs.writeFileSync(path.join(says, 'install.cjs'), 'process.exit(2);');
  assert.equal(messageOf(() => installPackages(says)), 'node install.cjs exited 2: it printed no reason');
});

test('the install, and the choice of its command, run under the environment given', (t) => {
  const dir = installing(t, "console.error(process.env.PILOT_FIXTURE ?? 'unset'); process.exit(1);");
  const env = { ...process.env, PILOT_FIXTURE: 'given' };
  // A caller's own GIT_DIR names another repository, whose `pilot.install` is not this one's.
  t.after(() => delete process.env.GIT_DIR);
  process.env.GIT_DIR = path.join(dir, 'elsewhere');

  assert.equal(messageOf(() => installPackages(dir, { env })), 'node install.cjs exited 1: given');
});
