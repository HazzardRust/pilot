/**
 * The mutation phase of `pilot evidence` (fundamentalist-evidence S2; spec 1, 7, 8, L4, A4): one mutant per covered
 * changed line, run against the green test files that covered it, in the throwaway worktree. Each test builds its
 * own temp git repo: a `base` tag holding only package.json and its lockfile, then a HEAD commit adding the files.
 */

import { main, runEvidence } from '../evidence.mjs';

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

/** The harness limit for a test that runs the whole pipeline, over the gate's 60 s `--test-timeout`: a loaded machine needs it. */
const PIPELINE_MS = 120_000;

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
    'hooks/lib/deck-secret.js': "const os = require('node:os');\nexports.isHome = (p) => p === os.homedir();\n",
    'test/store.test.mjs': `${HEADER}import { isTwo } from '../deck/store.mjs';\nimport { isHome } from '../hooks/lib/deck-secret.js';\n`
      + "test('two', () => { assert.equal(isTwo(2), true); assert.equal(isHome('x'), false); });\n",
  });
  const { mutation } = await runEvidence({ dir, base: 'base', out });
  assert.deepEqual(mutation.skipped, [{ file: 'deck/store.mjs', why: 'state module' }, { file: 'hooks/lib/deck-secret.js', why: 'state module' }]);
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

/** A test that hangs, keeping its process alive, when `isTwo(2)` is not true: a mutant's, never the baseline's. */
const HANGS_ON_MUTANT = `${HEADER}import { isTwo } from '../lib.mjs';\n`
  + "test('two', async () => { if (!isTwo(2)) await new Promise(() => setInterval(() => {}, 1000)); });\n";

test('a mutant over its own budget is timed out, never killed', async (t) => {
  const { dir, out } = fixture(t, { 'lib.mjs': IS_TWO, 'test/lib.test.mjs': HANGS_ON_MUTANT });
  const { mutation } = await runEvidence({ dir, base: 'base', out, budgets: { mutantMs: 8000 } });
  assert.deepEqual([mutation.timedOut, mutation.killed, mutation.untested], [1, 0, 0], JSON.stringify(mutation));
  assert.match(fs.readFileSync(out, 'utf8'), /^Diff mutation: 0 killed of 1 mutants \(0 survived, 1 timed out, 0 unviable, 0 left over budget\)$/m);
});

test('a spent phase budget leaves the rest over, not run', { timeout: PIPELINE_MS }, async (t) => {
  const { dir, out } = fixture(t, {
    'lib.mjs': IS_TWO,
    'test/lib.test.mjs': `${HEADER}import { isTwo } from '../lib.mjs';\ntest('two', () => assert.equal(isTwo(2), true));\n`,
  });
  const { mutation } = await runEvidence({ dir, base: 'base', out, budgets: { mutationMs: 0 } });
  assert.deepEqual([mutation.killed, mutation.survived.length, mutation.timedOut, mutation.unviable, mutation.untested], [0, 0, 0, 0, 1],
    JSON.stringify(mutation));
});

test('the child env never names the live deck port', async (t) => {
  const { dir, out } = fixture(t, {
    'lib.mjs': IS_TWO,
    'test/port.test.mjs': `${HEADER}import { isTwo } from '../lib.mjs';\n`
      + "test('port', () => { isTwo(2); assert.match(process.env.PILOT_DECK_PORT ?? '', /^\\d+$/); assert.notEqual(process.env.PILOT_DECK_PORT, '4321'); });\n",
  });
  const { coverage } = await runEvidence({ dir, base: 'base', out });
  assert.deepEqual(coverage.baselineRed, [], 'the pinned port keeps the test green');
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  test(`an interrupted run leaves nothing behind (${signal})`, { timeout: PIPELINE_MS }, async (t) => {
    const marker = path.join(fs.realpathSync.native(os.tmpdir()), `pilot-interrupt-${process.pid}-${signal}`);
    const { dir, out } = fixture(t, {
      'lib.mjs': IS_TWO,
      'test/hang.test.mjs': `${HEADER}import fs from 'node:fs';\nimport { isTwo } from '../lib.mjs';\n`
        + `test('hang', async () => { isTwo(2); fs.writeFileSync(${JSON.stringify(marker)}, String(process.pid)); await new Promise(() => setInterval(() => {}, 1000)); });\n`,
    });
    let pid;
    t.after(() => {
      fs.rmSync(marker, { force: true });
      try { if (pid) process.kill(pid); } catch {}
    });
    const exit = main(['--dir', dir, '--base', 'base', '--out', out]);
    const until = Date.now() + 60_000;
    // Until the pid is whole: the hung test's write is not atomic.
    const read = () => { try { return fs.readFileSync(marker, 'utf8'); } catch { return ''; } };
    while (!/^\d+$/.test(read()) && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
    pid = Number(read());
    assert.ok(pid > 1, 'the hung test wrote its pid');
    const throwaway = git(dir, 'worktree', 'list', '--porcelain').split('\n')
      .filter((l) => l.startsWith('worktree ')).map((l) => l.slice('worktree '.length)).find((p) => path.resolve(p) !== path.resolve(dir));
    assert.ok(throwaway, 'the throwaway worktree is registered while the run is live');
    process.emit(signal, signal);
    const code = await Promise.race([exit, new Promise((r) => setTimeout(() => r('still running'), 30_000))]);
    assert.equal(code, 130);
    assert.equal(fs.readFileSync(out, 'utf8'), 'evidence: not run: interrupted\n');
    assert.equal(fs.existsSync(path.dirname(throwaway)), false, 'the temp dir is removed');
    assert.equal(git(dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length, 1);
    let alive = true;
    for (const stop = Date.now() + 5000; alive && Date.now() < stop; await new Promise((r) => setTimeout(r, 100))) {
      try { process.kill(pid, 0); } catch (err) { alive = err.code !== 'ESRCH'; }
    }
    assert.equal(alive, false, `the hung test process ${pid} is stopped`);
  });
}

// Forty mutants run one after another, each an `npm test` (about 1.4 s of npm start-up alone), so the run takes 50-80 s
// alone; the default 60 s limit timed out under the full suite. 180 s is 2.2 times the slowest reading.
test('the cap holds', { timeout: 180_000 }, async (t) => {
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
