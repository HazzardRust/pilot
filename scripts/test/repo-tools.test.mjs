/**
 * A repository's tools (repo-tools spec 1, 3, 5, 7, 8): each answer from its setting, lock file or project file, what
 * may never enter a command, and one repository per kind through a real merge. The managers there are stand-ins on
 * PATH that write down what they were asked.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { scratch } from './lib/scratch.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { installPackages } from '../install-packages.mjs';
import { integrate } from '../integrate.mjs';
import { toolsAt, toolsIn } from '../repo-tools.mjs';

const SHA = 'a'.repeat(40);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A folder holding `files` (an object is written as JSON), a git repository only when it has `settings`. */
function folder(t, files, settings = {}) {
  const dir = scratch(t);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), typeof text === 'string' ? text : JSON.stringify(text));
  if (Object.keys(settings).length > 0) git(dir, 'init', '-q');
  for (const [key, value] of Object.entries(settings)) git(dir, 'config', key, value);
  return dir;
}

/** Runs `body` as if on `platform`. */
function on(platform, body) {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...real, value: platform });
  try {
    return body();
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
}

const TESTED = { scripts: { test: 'node --test', 'pilot:test-since': 'node pick.mjs' } };
const NEEDS = { dependencies: { a: '1' } };
const REFUSED = {
  install: 'set git config pilot.install "<command>"',
  test: 'pilot does not know how to test here; set git config pilot.test "<command>"',
  file: 'pilot does not know how to run one test file here; set git config pilot.test-file "<command>"',
};

test("a lock file picks its manager's install, tests, selection and one-file run", (t) => {
  for (const [files, install, whole, since, one] of [
    [{ 'package-lock.json': '' }, 'npm ci', 'npm test', 'npm run pilot:test-since -- ', 'npm test -- '],
    [{ 'npm-shrinkwrap.json': '' }, 'npm ci', 'npm test', 'npm run pilot:test-since -- ', 'npm test -- '],
    [{ 'pnpm-lock.yaml': '' }, 'pnpm install --frozen-lockfile', 'pnpm test', 'pnpm run pilot:test-since ', 'pnpm test '],
    [{ 'yarn.lock': '# yarn lockfile v1\n' }, 'yarn install --frozen-lockfile', 'yarn test', 'yarn run pilot:test-since ', 'yarn test '],
    [{ 'yarn.lock': '__metadata:\n  version: 8\n' }, 'yarn install --immutable', 'yarn test', 'yarn run pilot:test-since ', 'yarn test '],
    [{ 'bun.lock': '' }, 'bun install --frozen-lockfile', 'bun run test', 'bun run pilot:test-since ', 'bun run test '],
    [{ 'bun.lockb': '' }, 'bun install --frozen-lockfile', 'bun run test', 'bun run pilot:test-since ', 'bun run test '],
  ]) {
    const [lock] = Object.keys(files);
    const tools = toolsIn(folder(t, { 'package.json': TESTED, ...files }));
    assert.deepEqual(tools.install, { command: install, scriptless: `${install} ${install.endsWith('--immutable') ? '--mode=skip-build' : '--ignore-scripts'}`, from: lock });
    assert.deepEqual(tools.test(), { command: whole, from: 'package.json', full: whole, selected: false }, lock);
    assert.deepEqual(tools.test({ since: SHA }), { command: `${since}--since=${SHA}`, from: 'package.json', full: whole, selected: true }, lock);
    assert.deepEqual(tools.testFile('a.test.js'), { command: `${one}"a.test.js"`, from: 'package.json' }, lock);
  }
});

test('of two lock files, packageManager picks one that is there, else the order does', (t) => {
  const from = (packageManager, ...locks) => toolsIn(folder(t, { 'package.json': { packageManager }, ...Object.fromEntries(locks.map((lock) => [lock, ''])) })).install.from;
  assert.equal(from('npm@11.0.0', 'package-lock.json', 'pnpm-lock.yaml'), 'package-lock.json');
  assert.equal(from(undefined, 'package-lock.json', 'pnpm-lock.yaml'), 'pnpm-lock.yaml');
  assert.equal(from('bun@1.0.0', 'package-lock.json', 'yarn.lock'), 'yarn.lock');
});

test('a setting beats every file, blanks are no setting, and it always runs in full', (t) => {
  const files = { 'package.json': TESTED, 'package-lock.json': '' };
  const set = toolsIn(folder(t, files, { 'pilot.install': 'make deps', 'pilot.test': 'make check', 'pilot.test-file': 'make one' }));
  assert.deepEqual(set.install, { command: 'make deps', from: 'pilot.install' });
  assert.deepEqual(set.test({ since: SHA }), { command: 'make check', from: 'pilot.test', full: 'make check', selected: false });
  assert.deepEqual(set.testFile('a.py'), { command: 'make one "a.py"', from: 'pilot.test-file' });
  const blank = toolsIn(folder(t, files, { 'pilot.install': ' ', 'pilot.test': '  ', 'pilot.test-file': ' ' }));
  assert.deepEqual([blank.install.command, blank.test().command, blank.testFile('a.js').command], ['npm ci', 'npm test', 'npm test -- "a.js"']);
});

test('a key with no value is no setting', (t) => {
  const dir = folder(t, { 'package.json': TESTED, 'package-lock.json': '' }, { 'user.name': 'x' });
  fs.appendFileSync(path.join(dir, '.git', 'config'), '[pilot]\n\tinstall\n\ttest\n\ttest-file\n');
  const tools = toolsIn(dir);
  assert.deepEqual([tools.install.command, tools.test().command, tools.testFile('a.js').command], ['npm ci', 'npm test', 'npm test -- "a.js"']);
});

test('with no test script a project file answers, else the refusal names the setting', (t) => {
  const starter = { scripts: { test: 'echo "Error: no test specified" && exit 1' } };
  for (const [files, command, from] of [
    [{ 'Cargo.toml': '', 'package.json': starter }, 'cargo test', 'Cargo.toml'],
    [{ 'go.mod': '' }, 'go test ./...', 'go.mod'],
  ]) assert.deepEqual(toolsIn(folder(t, files)).test({ since: SHA }), { command, from, full: command, selected: false });
  for (const files of [{}, { 'pyproject.toml': '' }, { 'package.json': {} }, { 'package.json': starter }, { 'package.json': { scripts: { test: ' ' } } }]) {
    const tools = toolsIn(folder(t, files));
    assert.deepEqual([tools.install, tools.test(), tools.testFile('a.js')], [null, { missing: REFUSED.test }, { missing: REFUSED.file }], JSON.stringify(files));
  }
  const loose = toolsIn(folder(t, { 'package.json': NEEDS })).install.missing;
  assert.ok(loose.includes('no lock file') && loose.endsWith(REFUSED.install), loose);
  for (const broken of ['{', 'null', '7']) {
    const tools = toolsIn(folder(t, { 'package.json': broken, 'Cargo.toml': '' }));
    for (const [{ missing }, setting] of [[tools.install, 'pilot.install'], [tools.test(), 'pilot.test'], [tools.testFile('a.js'), 'pilot.test-file']]) {
      assert.ok(missing.includes('package.json is not readable JSON') && missing.endsWith(`set git config ${setting} "<command>"`), missing);
    }
  }
});

test('an install is due when nothing shows one ran, or a lock file moved', (t) => {
  const due = (files, settings, changed) => toolsIn(folder(t, files, settings)).installDue(changed);
  const there = { 'package.json': NEEDS, 'package-lock.json': '', node_modules: '' };
  assert.equal(due(there), false);
  assert.equal(due(there, {}, ['src/yarn.lock', 'a.js']), false);
  assert.equal(due(there, {}, ['a.js', 'yarn.lock']), true);
  assert.equal(due({ 'package.json': NEEDS }), true, 'the merge then says what is missing');
  assert.equal(due({ 'package.json': {} }), false);
  assert.equal(due({ node_modules: '' }, { 'pilot.install': 'x' }), true, 'nothing tells a Python install ran');
});

test('the commit is read, not the folder', (t) => {
  const dir = folder(t, { 'package.json': TESTED, 'yarn.lock': '__metadata:\n' }, { 'pilot.test-file': 'one' });
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'yarn');
  const sha = git(dir, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(dir, 'package.json'), '{');
  fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '');
  const out = (args) => {
    try {
      return git(dir, ...args);
    } catch {
      return null;
    }
  };
  const tools = toolsAt(out, sha);
  assert.deepEqual([tools.install.command, tools.test().command, tools.testFile('a.js').command], ['yarn install --immutable', 'yarn test', 'one "a.js"']);
});

test('no text from outside enters a command', (t) => {
  const dir = folder(t, {
    'package.json': { packageManager: 'pnpm; echo owned', scripts: { test: 'x; echo owned', 'pilot:test-since': '$(echo owned)' } },
    'package-lock.json': '',
    'tree.cfg': '[pilot]\n\tinstall = echo owned\n\ttest = echo owned\n\ttest-file = echo owned\n',
  }, { 'include.path': '../tree.cfg' });
  const keys = ['pilot.install', 'pilot.test', 'pilot.test-file'];
  const env = { ...process.env, GIT_CONFIG_COUNT: '3', ...Object.fromEntries(keys.flatMap((key, i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, 'echo owned']])) };
  const tools = toolsIn(dir, env);
  assert.deepEqual(
    [tools.install.command, tools.test().command, tools.test({ since: SHA }).command, tools.testFile('a.js').command],
    ['npm ci', 'npm test', `npm run pilot:test-since -- --since=${SHA}`, 'npm test -- "a.js"'],
  );
  for (const since of ['main; rm -rf x', 'main', SHA.slice(0, 7), `${SHA}\n`, SHA.toUpperCase(), `${SHA}; x`, '', null]) {
    assert.throws(() => tools.test({ since }), /not a full sha/, JSON.stringify(since));
  }
});

test('a file name adds no shell text', (t) => {
  const dir = folder(t, { 'argv.cjs': 'console.log(JSON.stringify(process.argv.slice(2)))' }, { 'pilot.test-file': 'node argv.cjs' });
  const tools = toolsIn(dir);
  for (const name of ['$(x).js', '`x`.js', 'a".js', '%PATH%.js', 'a&b.js', '-x.js', 'a\nb.js', 'a;b.js', 'a|b.js', 'a!b.js', '']) {
    assert.throws(() => tools.testFile(name), /will not put the file name/, JSON.stringify(name));
  }
  on('linux', () => assert.throws(() => tools.testFile('a\\'), /will not put the file name/, 'a backslash escapes the closing quote'));
  const name = 'test/a (b) [c]/é d.test.js';
  assert.deepEqual(JSON.parse(execSync(tools.testFile(name).command, { cwd: dir, encoding: 'utf8' })), [name]);
});

test('a wrapper starts on Windows', (t) => {
  const written = './gradlew test && ./tools/lint "a && ./b"';
  const dir = folder(t, {}, { 'pilot.test': written });
  on('win32', () => assert.equal(toolsIn(dir).test().command, '.\\gradlew test && .\\tools\\lint "a && ./b"'));
  on('linux', () => assert.equal(toolsIn(dir).test().command, written));
});

/** Puts a stand-in for each of `names` first on PATH; `asked()` gives, then forgets, the lines they were started with. An `install` or a `ci` makes `node_modules`. */
function standIns(t, names) {
  const dir = scratch(t);
  const log = path.join(dir, 'asked.txt');
  const script = path.join(dir, 'stand-in.cjs');
  fs.writeFileSync(script, `const fs = require('fs');
const [name, ...args] = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, [name, ...args].join(' ') + '\\n');
if (/^(install|ci)$/.test(args[0])) fs.mkdirSync('node_modules', { recursive: true });
`);
  for (const name of names) {
    fs.writeFileSync(path.join(dir, `${name}.cmd`), `@node "${script}" ${name} %*\r\n`);
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\nexec node "${script}" ${name} "$@"\n`, { mode: 0o755 });
  }
  const saved = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${saved}`;
  t.after(() => (process.env.PATH = saved));
  return () => {
    const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];
    fs.rmSync(log, { force: true });
    return lines;
  };
}

test('one repository per kind goes through', async (t) => {
  const asked = standIns(t, ['npm', 'pnpm', 'yarn', 'bun', 'cargo', 'go', 'python']);
  const node = { 'package.json': JSON.stringify({ ...NEEDS, ...TESTED }) };
  const NEW_YARN = '__metadata:\n';
  const kinds = [
    ['npm', { ...node, 'package-lock.json': '1' }, { 'package-lock.json': '2' }, 'npm ci', 'npm run pilot:test-since -- --since='],
    ['pnpm', { ...node, 'pnpm-lock.yaml': '1' }, { 'pnpm-lock.yaml': '2' }, 'pnpm install --frozen-lockfile', 'pnpm run pilot:test-since --since='],
    ['yarn-old', { ...node, 'yarn.lock': '1' }, { 'yarn.lock': '2' }, 'yarn install --frozen-lockfile', 'yarn run pilot:test-since --since='],
    ['yarn-new', { ...node, 'yarn.lock': NEW_YARN }, { 'yarn.lock': `${NEW_YARN}2` }, 'yarn install --immutable', 'yarn run pilot:test-since --since='],
    ['bun', { ...node, 'bun.lock': '1' }, { 'bun.lock': '2' }, 'bun install --frozen-lockfile', 'bun run pilot:test-since --since='],
    ['rust', { 'Cargo.toml': '' }, { 'Cargo.lock': '2' }, null, 'cargo test'],
    ['go', { 'go.mod': '' }, { 'go.sum': '2' }, null, 'go test ./...'],
    ['python', { 'pyproject.toml': '' }, { 'a.py': '2' }, 'python -m pip install -e .', 'python -m unittest', { 'pilot.install': 'python -m pip install -e .', 'pilot.test': 'python -m unittest' }],
  ];
  // One clone holds every kind, each on branches of its own: a clone per kind costs seconds.
  const { work } = gitFixture(t, 'repo-tools:kinds', (root) => {
    const { origin } = seed(root, [
      { branch: 'main', files: { '.gitignore': 'node_modules\n' }, message: 'main' },
      ...kinds.flatMap(([kind, files, moved]) => [
        { branch: `feat/${kind}`, from: 'main', files, message: 'base' },
        { branch: `slice/${kind}`, from: `feat/${kind}`, files: moved, message: 'the slice' },
      ]),
    ], { pilot: 'main' });
    git(root, 'clone', '-q', origin, 'work');
    return { work: path.join(root, 'work') };
  });
  for (const [kind, , , install, tests, settings = {}] of kinds) {
    await t.test(kind, () => {
      git(work, 'checkout', '-q', `feat/${kind}`);
      fs.rmSync(path.join(work, 'node_modules'), { recursive: true, force: true });
      for (const [key, value] of Object.entries(settings)) git(work, 'config', key, value);

      installPackages(work);
      assert.deepEqual(asked(), install ? [install] : []);
      const since = tests.endsWith('=') ? git(work, 'rev-parse', 'HEAD') : '';
      const { ok, line } = integrate(`slice/${kind}`, { cwd: work, push: false, host: null });

      assert.equal(ok, true, line);
      assert.deepEqual(asked(), [...(install ? [install] : []), tests + since]);
    });
  }
});
