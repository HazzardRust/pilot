/**
 * A second gate waits for its turn (process-gc spec 5, S6; L8, L15; test-turns spec 1, 2, 7). One gate holds the
 * slot at once, machine-wide; the next says once whose it waits on and starts when it
 * frees, a dead holder's slot is taken over, and a gate inside a gate takes no second slot.
 */

import './lib/fake-home.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { takeSlot, GATE_SLOTS } = await import('../gate-slots.mjs');
const { runTests } = await import('../integrate.mjs');

function scratch(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pilot-gate-slots-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const never = () => assert.fail('took the slot without waiting, so it must never sleep');
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

test('one holder, the second waits and says so', (t) => {
  const dir = scratch(t, 'locks');
  const env = {};
  const alive = () => true;
  const first = takeSlot({ dir, cwd: 'C:/repo/a', env, alive, sleep: never });
  assert.equal(GATE_SLOTS, 1);
  assert.deepEqual([first.slot, first.waited], [0, false]);

  const { since } = JSON.parse(fs.readFileSync(path.join(dir, 'slot-0.json'), 'utf8'));
  const said = [];
  let sleeps = 0;
  let freed;
  const sleep = (ms) => {
    assert.ok(ms > 0, 'it sleeps between looks, never spins');
    if (++sleeps < 2) return;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    freed = new Date().toISOString();
    first.release();
  };
  const second = takeSlot({ dir, cwd: 'C:/repo/b', env, alive, sleep, say: (line) => said.push(line) });

  assert.deepEqual(said, [`gate: waiting for a slot: pid ${process.pid} in C:/repo/a since ${since}`], 'once, naming the holder');
  assert.equal(sleeps, 2);
  assert.deepEqual([second.slot, second.waited], [0, true], 'the freed slot');
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'slot-0.json'), 'utf8')).since >= freed, 'since it holds, not since it came');
  second.release();
  assert.deepEqual(files(dir), [], 'a released slot leaves nothing behind');
});

/** Resolves once `check` answers, and fails naming `what` after 60 s. */
async function until(check, what) {
  for (const end = Date.now() + 60_000; !check(); await new Promise((resolve) => setTimeout(resolve, 20))) assert.ok(Date.now() < end, what);
}

/**
 * Gates in processes of their own, taking turns in one scratch folder: `gate(name, { first, runs, hold })` starts one that
 * takes its turn `runs` times and, while it has it, writes `+name`, holds until a file starting with `hold` is in the folder
 * (none given, at once), and writes `-name`. `log()` is what they wrote; `waiting(n)` resolves once `n` records wait.
 */
function turns(t) {
  const dir = scratch(t, 'turns');
  const log = path.join(scratch(t, 'log'), 'log');
  const script = `import fs from 'node:fs';
import { takeSlot } from ${JSON.stringify(new URL('../gate-slots.mjs', import.meta.url).href)};
const { dir, log, name, first, runs, hold } = JSON.parse(process.argv[1]);
for (let run = 0; run < runs; run += 1) {
  const { release } = takeSlot({ dir, cwd: name, env: {}, first });
  fs.appendFileSync(log, '+' + name + ' ');
  while (!fs.readdirSync(dir).some((file) => file.startsWith(hold))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  fs.appendFileSync(log, '-' + name + ' ');
  release();
}`;
  const gate = (name, { first = false, runs = 1, hold = '' } = {}) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, JSON.stringify({ dir, log, name, first, runs, hold })], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
    t.after(() => child.kill());
    return { child, done: once(child, 'exit') };
  };
  const said = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '');
  const waiting = (n) => until(() => files(dir).filter((file) => file.startsWith('wait-')).length === n, `${n} never waited`);
  return { dir, gate, said, waiting };
}

test("a dead holder's turn is taken", async (t) => {
  const { dir, gate, said, waiting } = turns(t);
  const holder = gate('holder', { hold: 'never' });
  await until(() => said() === '+holder', 'the holder never started');
  const waiter = gate('waiter');
  await waiting(1);
  holder.child.kill('SIGKILL');
  await holder.done;
  const from = Date.now();
  await until(() => said() !== '+holder', 'the waiter never started');
  const took = Date.now() - from;
  assert.ok(took < 5000, `the waiter started ${took} ms after the holder died`);
  await waiter.done;
  assert.equal(said(), '+holder +waiter -waiter');

  // The number of a process that is alive, but that started after the record: the system gave it out again.
  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true });
  t.after(() => other.kill());
  fs.writeFileSync(path.join(dir, 'slot-0.json'), JSON.stringify({ pid: other.pid, dir: 'C:/gone', since: new Date(Date.now() - 300_000).toISOString() }));
  const slot = takeSlot({ dir, cwd: 'C:/repo/x', env: {}, sleep: never, say: never });
  assert.deepEqual([slot.slot, slot.waited], [0, false], 'granted at once, with nothing to say');
  slot.release();
});

test('a landing goes first and starves nobody', async (t) => {
  const { dir, gate, said, waiting } = turns(t);
  const holder = takeSlot({ dir, cwd: 'C:/repo/holder', env: {}, sleep: never });
  const killed = gate('killed');
  await waiting(1);
  // It has its turn until the landing's second run is waiting.
  const first = gate('first', { hold: 'wait-0' });
  await waiting(2);
  const second = gate('second');
  await waiting(3);
  const landing = gate('landing', { first: true, runs: 2 });
  await waiting(4);
  killed.child.kill('SIGKILL');
  await killed.done;

  holder.release();
  await Promise.all([first, second, landing].map(({ done }) => done));

  assert.equal(said(), '+landing -landing +first -first +landing -landing +second -second');
  assert.deepEqual(files(dir), [], 'no record is left, the dead one included');
});

test('a waiting record that cannot be removed loses no turn', (t) => {
  const dir = scratch(t, 'locks');
  const held = takeSlot({ dir, cwd: 'C:/repo/a', env: {}, sleep: never });
  const rm = fs.rmSync;
  let refused = 0;
  t.mock.method(fs, 'rmSync', (file, options) => {
    if (path.basename(file).startsWith('wait-') && refused++ === 0) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    return rm(file, options);
  });
  const slot = takeSlot({ dir, cwd: 'C:/repo/b', env: {}, sleep: held.release, say: () => {} });
  assert.deepEqual([slot.slot, refused], [0, 1]);
  slot.release();
  assert.deepEqual(files(dir), [], 'the release removes the record too');
});

test("a release after a takeover leaves the new holder's slot", (t) => {
  const dir = scratch(t, 'locks');
  const old = takeSlot({ dir, cwd: 'C:/repo/old', env: {}, alive: () => true, sleep: never });
  const file = path.join(dir, `slot-${old.slot}.json`);
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, dir: 'C:/repo/new', since: new Date().toISOString() }));
  old.release();
  assert.deepEqual(files(dir), [`slot-${old.slot}.json`]);
});

const aged = (file) => fs.utimesSync(file, new Date(Date.now() - 20_000), new Date(Date.now() - 20_000));

test('a stale takeover lock is removed, then the dead slot taken', (t) => {
  const dir = scratch(t, 'locks');
  fs.writeFileSync(path.join(dir, 'slot-0.json'), JSON.stringify({ pid: 999_999_991, dir: 'C:/gone', since: '2026-10-12T00:00:00.000Z' }));
  fs.mkdirSync(path.join(dir, 'slot-0.json.takeover'));
  aged(path.join(dir, 'slot-0.json.takeover'));
  let sleeps = 0;
  const sleep = () => assert.ok(++sleeps < 3, 'the stale lock was never removed');
  const slot = takeSlot({ dir, slots: 1, cwd: 'C:/repo/x', env: {}, alive: () => false, sleep, say: () => {} });
  assert.deepEqual([slot.slot, files(dir)], [0, ['slot-0.json']]);
  slot.release();
});

const lockMkdir = (code) => {
  let fails = 1;
  return (target) => {
    if (target.endsWith('.takeover') && fails-- > 0) throw Object.assign(new Error(`${code}: mkdir '${target}'`), { code });
    return fs.mkdirSync(target);
  };
};

test('a takeover lock being removed reads as held', (t) => {
  const dir = scratch(t, 'locks');
  fs.writeFileSync(path.join(dir, 'slot-0.json'), JSON.stringify({ pid: 999_999_991, dir: 'C:/gone', since: '2026-10-12T00:00:00.000Z' }));
  let sleeps = 0;
  const sleep = () => assert.ok(++sleeps < 3, 'the slot was never taken on a later round');
  const slot = takeSlot({ dir, slots: 1, cwd: 'C:/repo/x', env: {}, alive: () => false, sleep, say: () => {}, mkdir: lockMkdir('EPERM') });
  assert.deepEqual([slot.slot, slot.waited, sleeps], [0, true, 1]);
  slot.release();
});

test('any other mkdir error still throws', (t) => {
  const dir = scratch(t, 'locks');
  fs.writeFileSync(path.join(dir, 'slot-0.json'), JSON.stringify({ pid: 999_999_991, dir: 'C:/gone', since: '2026-10-12T00:00:00.000Z' }));
  assert.throws(
    () => takeSlot({ dir, slots: 1, cwd: 'C:/repo/x', env: {}, alive: () => false, sleep: never, say: () => {}, mkdir: lockMkdir('ENOSPC') }),
    { code: 'ENOSPC' },
  );
});

test('a lock that keeps answering EPERM is a fault, not a wait', (t) => {
  const dir = scratch(t, 'locks');
  fs.writeFileSync(path.join(dir, 'slot-0.json'), JSON.stringify({ pid: 999_999_991, dir: 'C:/gone', since: '2026-10-12T00:00:00.000Z' }));
  const mkdir = (target) => {
    if (target.endsWith('.takeover')) throw Object.assign(new Error(`EPERM: mkdir '${target}'`), { code: 'EPERM' });
    return fs.mkdirSync(target);
  };
  let sleeps = 0;
  assert.throws(
    () => takeSlot({ dir, slots: 1, cwd: 'C:/repo/x', env: {}, alive: () => false, sleep: () => void sleeps++, say: () => {}, mkdir }),
    { code: 'EPERM' },
  );
  assert.equal(sleeps, 10, 'it waited STALE_MS / POLL_MS rounds, no fewer');
});

test('a slot and a waiting record unreadable for 10 s are taken over', (t) => {
  const dir = scratch(t, 'locks');
  for (const name of ['slot-0.json', 'wait-0-1-4.json']) {
    fs.writeFileSync(path.join(dir, name), '{"pid": 4');
    aged(path.join(dir, name));
  }
  const slot = takeSlot({ dir, slots: 1, cwd: 'C:/repo/x', env: {}, alive: () => true, sleep: never, say: never });
  assert.deepEqual([slot.slot, slot.waited], [0, false]);
  slot.release();
});

test('past its deadline a waiter throws naming each holder, an unreadable one too, in printable ASCII, and the files to delete', (t) => {
  // no-main-cut fix F4, F8: a fresh unreadable slot is not taken over, so it is a holder the timeout names.
  const dir = scratch(t, 'locks');
  const [corrupt, held] = [path.join(dir, 'slot-0.json'), path.join(dir, 'slot-1.json')];
  fs.writeFileSync(corrupt, '{"pid": 4');
  const other = takeSlot({ dir, slots: 2, cwd: 'C:/repo/\x1b[31mred\n', env: {}, alive: () => true, sleep: never });
  const { since } = JSON.parse(fs.readFileSync(held, 'utf8'));
  let slept = 0;
  assert.throws(
    () => takeSlot({ dir, slots: 2, cwd: 'C:/repo/x', env: {}, alive: () => true, wait: 2000, sleep: (ms) => (slept += ms), say: () => {} }),
    (err) => err.message === `still held after 2 s by an unreadable holder, pid ${process.pid} in C:/repo/?[31mred? since ${since}; if no gate holds it, delete ${corrupt}, ${held}`,
  );
  assert.equal(slept, 2000);
  assert.equal(fs.readFileSync(corrupt, 'utf8'), '{"pid": 4', 'it leaves the holders alone');
  other.release();
});

test('a gate inside a gate takes no slot', (t) => {
  const dir = path.join(scratch(t, 'locks'), 'slots');
  const slot = takeSlot({ dir, cwd: 'C:/repo/inner', env: { PILOT_GATE_SLOT: '1' }, alive: () => true, sleep: never, say: never });

  assert.equal(slot.waited, false);
  assert.deepEqual(files(dir), [], 'no file written');
  slot.release();
  assert.deepEqual(files(dir), []);

  const blank = takeSlot({ dir, cwd: 'C:/repo/outer', env: { PILOT_GATE_SLOT: '' }, alive: () => true, sleep: never });
  assert.deepEqual(files(dir), ['slot-0.json'], 'an empty PILOT_GATE_SLOT is no slot, so it takes one');
  blank.release();
});

test('runTests holds a slot while the suite runs', (t) => {
  const dir = path.join(scratch(t, 'locks'), 'slots');
  const home = scratch(t, 'home');
  const cwd = scratch(t, 'cwd');
  // Under `npm test` this process inherits the gate's slot (S7), so runTests would take none:
  // run it as a gate outside any gate would.
  const inherited = process.env.PILOT_GATE_SLOT;
  delete process.env.PILOT_GATE_SLOT;
  t.after(() => inherited !== undefined && (process.env.PILOT_GATE_SLOT = inherited));
  // The fake suite passes only while it sees a slot file naming its cwd and the slot in its env.
  const suite = path.join(scratch(t, 'suite'), 'suite.mjs');
  fs.writeFileSync(
    suite,
    [
      "import fs from 'node:fs';",
      "import path from 'node:path';",
      'const [dir, code] = process.argv.slice(2);',
      "const held = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));",
      'const ok = held.length === 1 && fs.realpathSync(held[0].dir) === fs.realpathSync(process.cwd()) && process.env.PILOT_GATE_SLOT !== undefined;',
      "console.log(ok ? 'held' : 'not held');",
      'process.exit(ok ? Number(code) : 9);',
    ].join('\n'),
  );

  const green = runTests(cwd, `node "${suite}" "${dir}" 0`, { label: 'slot-green', home, slots: { dir } });
  assert.equal(green.status, 0, 'the suite saw its slot');
  assert.deepEqual(files(dir), [], 'and it is gone after a green run');

  const red = runTests(cwd, `node "${suite}" "${dir}" 3`, { label: 'slot-red', home, slots: { dir } });
  assert.equal(red.status, 3, 'the suite saw its slot');
  assert.deepEqual(files(dir), [], 'and it is gone after a red run');
});
