/**
 * The mutation phase of `pilot evidence` (fundamentalist-evidence S2; spec 1, 7, 8, L4, A4): one mutant per covered
 * changed line, run against the green test files that covered it, in the throwaway worktree. Each test builds its
 * own temp git repo: a `base` tag holding only package.json and its lockfile, then a HEAD commit adding the files.
 */

import { runEvidence } from '../evidence.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false'];
const git = (cwd, ...args) => execFileSync('git', [...ID, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const PACKAGE = { name: 'fx', version: '1.0.0', private: true, scripts: { test: 'node --test' } };
const LOCK = { name: 'fx', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'fx', version: '1.0.0' } } };
const HEADER = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n";
const IS_TWO = 'export const isTwo = (x) => x === 2;\n';

/** A temp repo whose HEAD adds `files` (path to text) over a base of package.json and its lockfile. */
function fixture(t, files) {
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-mutation-test-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dir = path.join(tmp, 'repo');
  fs.mkdirSync(dir);
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  git(dir, 'init', '-q', '-b', 'main');
  write('package.json', `${JSON.stringify(PACKAGE, null, 2)}\n`);
  write('package-lock.json', `${JSON.stringify(LOCK, null, 2)}\n`);
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'tag', 'base');
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'head');
  return { dir, out: path.join(tmp, 'evidence.txt') };
}

test('a covered changed line is mutated once and scored', async (t) => {
  const asserted = fixture(t, {
    'lib.mjs': IS_TWO,
    'test/lib.test.mjs': `${HEADER}import { isTwo } from '../lib.mjs';\ntest('two', () => assert.equal(isTwo(2), true));\n`,
  });
  const killed = await runEvidence({ dir: asserted.dir, base: 'base', out: asserted.out });
  assert.equal(killed.mutation.killed, 1, JSON.stringify(killed.mutation));
  assert.deepEqual(killed.mutation.survived, []);
  assert.match(fs.readFileSync(asserted.out, 'utf8'),
    /^Diff mutation: 1 killed of 1 mutants \(0 survived, 0 timed out, 0 unviable, 0 left over budget\)$/m);

  const unasserted = fixture(t, {
    'lib.mjs': IS_TWO,
    'test/lib.test.mjs': `${HEADER}import { isTwo } from '../lib.mjs';\ntest('two', () => { isTwo(2); });\n`,
  });
  const survived = await runEvidence({ dir: unasserted.dir, base: 'base', out: unasserted.out });
  assert.equal(survived.mutation.killed, 0, JSON.stringify(survived.mutation));
  assert.deepEqual(survived.mutation.survived, [{ file: 'lib.mjs', line: 1, from: '===', to: '!==' }]);
  assert.match(fs.readFileSync(unasserted.out, 'utf8'), /^Survived: lib\.mjs:1 === → !==$/m);
  assert.equal(fs.readFileSync(path.join(unasserted.dir, 'lib.mjs'), 'utf8'), IS_TWO, '--dir is never mutated');
});

test('a baseline-red file kills nothing', async (t) => {
  const { dir, out } = fixture(t, {
    'lib.mjs': IS_TWO,
    'test/red.test.mjs': `${HEADER}import { isTwo } from '../lib.mjs';\ntest('red', () => { isTwo(2); assert.fail('red with or without a mutant'); });\n`,
  });
  const evidence = await runEvidence({ dir, base: 'base', out });
  assert.deepEqual(evidence.coverage.baselineRed, ['test/red.test.mjs']);
  assert.deepEqual([evidence.mutation.killed, evidence.mutation.survived], [0, []], JSON.stringify(evidence.mutation));
});

test('a state module is never mutated', async (t) => {
  const { dir, out } = fixture(t, {
    'deck/store.mjs': IS_TWO,
    'paths.mjs': "import os from 'node:os';\nexport const isHome = (p) => p === os.homedir();\n",
    'test/store.test.mjs': `${HEADER}import { isTwo } from '../deck/store.mjs';\nimport { isHome } from '../paths.mjs';\n`
      + "test('two', () => { assert.equal(isTwo(2), true); assert.equal(isHome('x'), false); });\n",
  });
  const { mutation } = await runEvidence({ dir, base: 'base', out });
  assert.deepEqual(mutation.skipped, [{ file: 'deck/store.mjs', why: 'state module' }, { file: 'paths.mjs', why: 'state module' }]);
  assert.equal(mutation.killed + mutation.survived.length + mutation.unviable + mutation.timedOut, 0, JSON.stringify(mutation));
  assert.match(fs.readFileSync(out, 'utf8'), /^Not mutated: deck\/store\.mjs \(state module, not mutated\)$/m);
});

test('an unparsable mutant is unviable, not killed', async (t) => {
  // Pins that any mutant failing `node --check` is unviable; reached via `<!--` (a comment in a script), read as `<`.
  const { dir, out } = fixture(t, {
    'lib.cjs': 'exports.one = () => 1 <!-- 1\n',
    'test/lib.test.cjs': "const { test } = require('node:test');\nconst assert = require('node:assert/strict');\n"
      + "const { one } = require('../lib.cjs');\ntest('one', () => assert.equal(one(), 1));\n",
  });
  const { mutation } = await runEvidence({ dir, base: 'base', out });
  assert.equal(mutation.unviable, 1, JSON.stringify(mutation));
  assert.equal(mutation.killed, 0);
});

test('the cap holds', async (t) => {
  const lines = (from) => Array.from({ length: 30 }, (_, i) => `export const f${from + i} = (x) => x > ${from + i};\n`).join('');
  const { dir, out } = fixture(t, {
    'a.mjs': lines(0),
    'b.mjs': lines(30),
    'test/all.test.mjs': `${HEADER}import * as a from '../a.mjs';\nimport * as b from '../b.mjs';\n`
      + "test('all', () => { for (const f of [...Object.values(a), ...Object.values(b)]) f(1); });\n",
  });
  const { mutation } = await runEvidence({ dir, base: 'base', out });
  assert.equal(mutation.survived.length, 40, JSON.stringify(mutation));
  assert.equal(mutation.untested, 20);
  assert.equal(mutation.survived.filter((s) => s.file === 'a.mjs').length, 20, 'the cap is spread over files');
  assert.match(fs.readFileSync(out, 'utf8'), /^Diff mutation: 0 killed of 40 mutants \(40 survived, 0 timed out, 0 unviable, 20 left over budget\)$/m);
});
