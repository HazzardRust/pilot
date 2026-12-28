/**
 * merge-rules L5 to L8: at merge scope (`scope: 'merge'`, env `PILOT_TEST_SCOPE=merge`, which `pilot integrate` sets)
 * the selection stops at an unchanged file that more than `HUB_TESTS` tests reach, and its scope line says it is
 * partial. The default scope is asked on the same tree each time, since land uses it and it must not narrow.
 */

import { gitFixture } from './lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { selectTests, scopeLine, scopeOf, TREE_TESTS } = await import('../select-tests.mjs');
const { runGate } = await import('../gate.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const write = (dir, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};

const TREE = TREE_TESTS[0];
const many = (n, prefix) => Array.from({ length: n }, (_, i) => `test/${prefix}${i}.test.mjs`);

/** leaf <- hub <- 101 tests, leaf <- edge <- 100 tests, and one test of each kind that names or imports a file. */
const REPO = (dir) => {
  git(dir, 'init', '-q', '-b', 'main');
  write(dir, 'package.json', '{}\n');
  write(dir, 'agents/one.md', 'one\n');
  write(dir, 'lib/leaf.mjs', 'export const l = 1;\n');
  write(dir, 'lib/hub.mjs', "export * from './leaf.mjs';\n");
  write(dir, 'lib/edge.mjs', "export * from './leaf.mjs';\n");
  for (const rel of many(101, 'hub')) write(dir, rel, "import '../lib/hub.mjs';\n");
  for (const rel of many(100, 'edge')) write(dir, rel, "import '../lib/edge.mjs';\n");
  write(dir, 'test/direct.test.mjs', "import '../lib/leaf.mjs';\n");
  write(dir, 'test/names-leaf.test.mjs', "const f = 'leaf.mjs';\n");
  write(dir, 'test/names-hub.test.mjs', "const f = 'hub.mjs';\n");
  write(dir, 'test/names-edge.test.mjs', "const f = 'edge.mjs';\n");
  write(dir, 'test/walks-agents.test.mjs', "const d = 'agents';\n");
  write(dir, 'test/walks-other.test.mjs', "const d = 'agents-old';\n");
  write(dir, TREE, '\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'one');
  return { dir };
};

const repo = (t) => gitFixture(t, 'merge:repo', REPO).dir;
const relative = (dir, selection) => selection.files.map((file) => path.relative(dir, file).split(path.sep).join('/'));
const at = (dir, scope) => selectTests({ cwd: dir, since: 'main', ...(scope ? { scope } : {}) });

test('a merge stops at an unchanged hub and follows a file 100 tests reach', (t) => {
  const dir = repo(t);
  fs.appendFileSync(path.join(dir, 'lib/leaf.mjs'), '// changed\n');
  const near = [...many(100, 'edge'), 'test/direct.test.mjs', 'test/names-leaf.test.mjs', 'test/names-edge.test.mjs', TREE];
  assert.deepEqual(relative(dir, at(dir, 'merge')).sort(), near.sort());
  const wide = relative(dir, at(dir));
  assert.deepEqual(wide.sort(), [...near, ...many(101, 'hub'), 'test/names-hub.test.mjs'].sort(), 'the default selection is not narrowed');
});

test('a merge follows a changed hub', (t) => {
  const dir = repo(t);
  fs.appendFileSync(path.join(dir, 'lib/hub.mjs'), '// changed\n');
  assert.deepEqual(relative(dir, at(dir, 'merge')).sort(), [...many(101, 'hub'), 'test/names-hub.test.mjs', TREE].sort());
});

test('a changed script whose only way to a test is through a hub is followed past it', async (t) => {
  for (const [name, file, change] of [
    ['edited', 'behind.mjs', (full) => fs.appendFileSync(full, '// changed\n')],
    ['deleted', 'behind.mjs', (full) => fs.rmSync(full)],
    ['a TypeScript module', 'behind.ts', (full) => fs.appendFileSync(full, '// changed\n')],
  ]) {
    await t.test(name, (t) => {
      const dir = repo(t);
      write(dir, `lib/${file}`, 'export const b = 1;\n');
      fs.appendFileSync(path.join(dir, 'lib/hub.mjs'), `export * from './${file}';\n`);
      git(dir, 'add', '.');
      git(dir, 'commit', '-q', '-m', 'behind');
      change(path.join(dir, 'lib', file));
      assert.deepEqual(relative(dir, at(dir, 'merge')).sort(), [...many(101, 'hub'), 'test/names-hub.test.mjs', TREE].sort());
    });
  }
});

test('a merge selects the tests that quote a changed .md file\'s top folder', (t) => {
  const dir = repo(t);
  fs.appendFileSync(path.join(dir, 'agents/one.md'), 'two\n');
  assert.deepEqual(relative(dir, at(dir, 'merge')).sort(), [TREE, 'test/walks-agents.test.mjs'].sort());
  assert.deepEqual(relative(dir, at(dir)), [TREE], 'the default selection is unchanged');
});

test('a trigger file or a script no test reaches still runs everything at a merge', (t) => {
  const dir = repo(t);
  fs.appendFileSync(path.join(dir, 'package.json'), '\n');
  assert.equal(at(dir, 'merge').files, null);
  assert.equal(scopeLine(at(dir, 'merge')), 'full suite: package.json changed');
  git(dir, 'checkout', '-q', '--', '.');
  write(dir, 'lib/lonely.mjs', 'export const l = 1;\n');
  assert.equal(scopeLine(at(dir, 'merge')), 'full suite: lib/lonely.mjs reaches no test');
});

test('a long selection stays a selection: its paths are measured relative, and one still too long runs everything', (t) => {
  const dir = repo(t);
  const long = 'a'.repeat(80);
  const add = (from, to) => {
    for (let i = from; i < to; i++) write(dir, `test/${long}${i}.test.mjs`, '\n');
  };
  add(0, 200);
  for (const scope of [undefined, 'merge']) {
    const { files } = at(dir, scope);
    assert.equal(files.length, 201);
    assert.ok(files.join(' ').length > 24_000, 'the absolute paths are over the limit');
  }
  add(200, 260);
  for (const scope of [undefined, 'merge']) assert.match(scopeLine(at(dir, scope)), /^full suite: selection is \d+ characters of argv, over 24000$/);
});

/** Runs the gate at `scope` on `dir`; answers what it printed and the file arguments `node --test` was given. */
const gateRun = (t, dir, scope) => {
  const was = process.env.PILOT_TEST_SCOPE;
  if (scope === undefined) delete process.env.PILOT_TEST_SCOPE;
  else process.env.PILOT_TEST_SCOPE = scope;
  const out = [];
  const written = t.mock.method(process.stdout, 'write', (chunk) => out.push(String(chunk)) > 0);
  let argv;
  try {
    const spawns = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-select-merge-')), 'spawns.txt');
    t.after(() => fs.rmSync(path.dirname(spawns), { recursive: true, force: true }));
    const code = runGate(['--since=main'], { cwd: dir, spawns, read: () => [], spawn: (_node, args) => ((argv = args), { status: 0 }) });
    assert.equal(code, 0);
  } finally {
    written.mock.restore();
    if (was === undefined) delete process.env.PILOT_TEST_SCOPE;
    else process.env.PILOT_TEST_SCOPE = was;
  }
  return { text: out.join(''), files: argv.filter((arg) => !arg.startsWith('--')) };
};

test('the gate runs a merge on relative paths, the first absolute, and marks its line partial', (t) => {
  const dir = repo(t);
  fs.appendFileSync(path.join(dir, 'agents/one.md'), 'two\n');
  const merge = gateRun(t, dir, 'merge');
  // The first names the checkout, which the leftover census and `pilot gc` look for in a process's command.
  assert.deepEqual(merge.files, [path.resolve(dir, TREE), './test/walks-agents.test.mjs']);
  assert.match(scopeOf(merge.text), /^selected 2 of \d+ test files since [0-9a-f]{7}; deferred: tests past a hub$/);
  const wide = gateRun(t, dir, undefined);
  assert.deepEqual(wide.files, [path.resolve(dir, TREE)]);
  assert.match(scopeOf(wide.text), /^selected 1 of \d+ test files since [0-9a-f]{7}$/);
});
