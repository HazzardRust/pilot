/**
 * suite-at-landing S4 (spec 4; L9): a big run takes a gate slot. A selected run (`--since`
 * with a file list) of at most `TURN_FILES` takes none but marks its suite as needing none (R9), so a gate the suite
 * starts takes none either; a longer one (test-turns spec 1), a fallback (`files: null`) and a plain run take one and release it.
 */

import './lib/fake-home.mjs';
import { scratch } from './lib/scratch.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn as start } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { runGate, TURN_FILES } = await import('../gate.mjs');
const { takeSlot } = await import('../gate-slots.mjs');

const CWD = path.resolve('scratch-checkout');

/** `runGate(args, ...)` with the gate's own slot name out of the environment and output captured. */
function gate(t, args, options) {
  const saved = process.env.PILOT_GATE_SLOT;
  delete process.env.PILOT_GATE_SLOT;
  const out = [];
  const write = (chunk) => out.push(String(chunk));
  t.mock.method(process.stdout, 'write', write);
  t.mock.method(process.stderr, 'write', write);
  try {
    const code = runGate(args, { cwd: CWD, read: () => [], ...options });
    return { code, out: out.join('') };
  } finally {
    t.mock.restoreAll(); // a second call would keep the first one's writer
    if (saved !== undefined) process.env.PILOT_GATE_SLOT = saved;
  }
}

function counting() {
  const calls = { slot: 0, release: 0 };
  const slot = () => {
    calls.slot++;
    return { slot: 1, waited: false, release: () => calls.release++ };
  };
  return { calls, slot };
}

const forbidden = () => {
  throw new Error('a selected run asked for a slot');
};

test('a selected run never asks for a slot', (t) => {
  let seen;
  const spawn = (cmd, argv, opts) => ((seen = opts), { status: 0 });
  const select = () => ({ files: ['a.test.mjs', 'b.test.mjs'], total: 9, since: 'abcdef0123' });
  const { code } = gate(t, ['--since=origin/pilot'], { select, slot: forbidden, spawn });
  assert.equal(code, 0);
  assert.equal(seen.env.PILOT_GATE_SLOT, 'selected');
});

test('the cut is 200 files', (t) => {
  assert.equal(TURN_FILES, 200);
  for (const [count, turns] of [[200, 0], [201, 1]]) {
    const { calls, slot } = counting();
    const select = () => ({ files: Array.from({ length: count }, (_, i) => `${i}.test.mjs`), total: 999, since: 'abcdef0123' });
    let seen;
    const { code } = gate(t, ['--since=origin/pilot'], { select, slot, spawn: (cmd, argv, opts) => ((seen = opts), { status: 0 }) });
    assert.deepEqual([code, calls, seen.env.PILOT_GATE_SLOT], [0, { slot: turns, release: turns }, turns ? '1' : 'selected'], `${count} files`);
  }
});

test('a waiting selection names the holder at once', async (t) => {
  const [cwd, tmp] = [scratch(t), scratch(t)];
  // The gate over the planted files, its suite a stand-in: what it waits for is the turn, not the tests.
  const suite = path.join(tmp, 'gate.mjs');
  fs.writeFileSync(suite, `import { runGate } from ${JSON.stringify(new URL('../gate.mjs', import.meta.url).href)};
process.exitCode = runGate(process.argv.slice(2), { cwd: ${JSON.stringify(cwd)}, read: () => [], spawn: () => ({ status: 0 }) });
`);
  fs.mkdirSync(path.join(cwd, 'test'));
  fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ scripts: { test: 'exit 1', 'test:changed': `node "${suite}"` } }));
  fs.writeFileSync(path.join(cwd, 'x.mjs'), '');
  for (let i = 0; i <= TURN_FILES; i += 1) fs.writeFileSync(path.join(cwd, 'test', `${i}.test.mjs`), "import '../x.mjs';\n");
  for (const args of [['init', '-q'], ['add', '.'], ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'one']]) execFileSync('git', args, { cwd, stdio: 'ignore', windowsHide: true });
  fs.writeFileSync(path.join(cwd, 'x.mjs'), '// changed\n');
  const turns = path.join(tmp, 'pilot-gate-slots');
  fs.mkdirSync(turns);
  const since = new Date().toISOString();
  fs.writeFileSync(path.join(turns, 'slot-0.json'), JSON.stringify({ pid: process.pid, dir: 'C:/holder', since }));

  const env = { ...process.env, PILOT_GATE_SLOT: '', TEMP: tmp, TMP: tmp, TMPDIR: tmp };
  const run = start(process.execPath, [fileURLToPath(new URL('../../bin/pilot.mjs', import.meta.url)), 'test', '--since', 'HEAD'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  t.after(() => run.kill());
  const said = { out: '', err: '' };
  run.stdout.on('data', (chunk) => (said.out += chunk));
  let from;
  const looking = setInterval(() => (from ??= fs.readdirSync(turns).some((name) => name.startsWith('wait-')) ? Date.now() : undefined), 20);
  t.after(() => clearInterval(looking));
  const named = new Promise((resolve) => run.stderr.on('data', (chunk) => (said.err += chunk).includes('\n') && resolve(Date.now())));
  const exit = once(run, 'exit');

  const at = await Promise.race([named, exit.then(() => assert.fail(`it ended without a wait: ${said.out}${said.err}`))]);
  assert.equal(said.err, `waiting for a turn: pid ${process.pid} in C:/holder since ${since}\n`);
  assert.ok(at - (from ?? at) < 5000, `named ${at - from} ms after the wait began`);
  assert.equal(run.exitCode, null, 'read while it still waits');
  fs.rmSync(path.join(turns, 'slot-0.json'));

  assert.deepEqual(await exit, [0, null], said.out + said.err);
  assert.match(said.out, /^tests green: .*; selected 201 of 201 test files since /m);
  assert.deepEqual(fs.readdirSync(turns), []);
});

test('a selected run\'s tests take no slot beside two holders', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-slot-scope-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const n of [0, 1]) fs.writeFileSync(path.join(dir, `slot-${n}.json`), JSON.stringify({ pid: process.pid, dir: 'elsewhere', since: new Date().toISOString() }));
  const select = () => ({ files: ['a.test.mjs'], total: 9, since: 'abcdef0123' });
  // The suite's test drives integrate: `runTests` takes a slot with the environment the gate gave it.
  const spawn = (cmd, argv, opts) => {
    const held = takeSlot({ dir, cwd: CWD, env: opts.env, alive: () => true, sleep: () => assert.fail('waited for a slot'), say: () => assert.fail('said waiting') });
    held.release();
    return { status: 0 };
  };
  const { code, out } = gate(t, ['--since=origin/pilot'], { select, slot: forbidden, spawn });
  assert.equal(code, 0);
  assert.doesNotMatch(out, /gate: waiting for a slot/);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['slot-0.json', 'slot-1.json']);
});

test('a fallback takes a slot', (t) => {
  const { calls, slot } = counting();
  const select = () => ({ files: null, total: 9, since: null });
  let seen;
  const spawn = (cmd, argv, opts) => ((seen = opts), { status: 0 });
  const { code } = gate(t, ['--since=origin/pilot'], { select, slot, spawn });
  assert.equal(code, 0);
  assert.deepEqual(calls, { slot: 1, release: 1 });
  assert.equal(seen.env.PILOT_GATE_SLOT, '1');
});

test('a plain run still takes a slot', (t) => {
  const { calls, slot } = counting();
  const { code } = gate(t, [], { slot, spawn: () => ({ status: 0 }) });
  assert.equal(code, 0);
  assert.deepEqual(calls, { slot: 1, release: 1 });
});

test('a selected run beside two holders starts at once', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-slot-scope-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const n of [0, 1]) fs.writeFileSync(path.join(dir, `slot-${n}.json`), JSON.stringify({ pid: process.pid, dir: 'elsewhere', since: new Date().toISOString() }));
  const slot = (options) =>
    takeSlot({ ...options, dir, alive: () => true, sleep: () => assert.fail('waited for a slot'), say: () => assert.fail('said waiting') });
  const select = () => ({ files: ['a.test.mjs'], total: 9, since: 'abcdef0123' });
  const { code, out } = gate(t, ['--since=origin/pilot'], { select, slot, spawn: () => ({ status: 0 }) });
  assert.equal(code, 0);
  assert.doesNotMatch(out, /gate: waiting for a slot/);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['slot-0.json', 'slot-1.json']);
});
