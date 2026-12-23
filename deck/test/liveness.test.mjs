/**
 * deck-never-blocks S1: the daemon's live check never reads the process list on main (spec 1; L3-L6). An
 * unjudged run is live, unremembered, until a read lands and judges it (E1, E2). A process that never opted
 * in keeps the synchronous read.
 */

import './no-open.mjs';

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { spawn } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';

const MINUTE = 60 * 1000;

// Booted a day ago: a run that began before the boot is dead with no read, and a CI machine is minutes old.
mock.method(os, 'uptime', () => 24 * 60 * 60);

/** The module with its own memory, as a fresh process has it. */
let copies = 0;
const freshLiveness = () => import(`../liveness.mjs?copy=${(copies += 1)}`);

/** A live pid that is not this process's: the test runner's. The rows below say it started a second ago. */
const PID = process.ppid;
const startedAt = (agoMs) => new Date(Date.now() - agoMs).toISOString();
/** A run that ended before the pid was handed to another process. */
const ghostOf = (pid = PID) => ({ pid, startedAt: startedAt(10 * MINUTE) });
/** A run whose pid is still its own session. */
const sessionOf = () => ({ pid: PID, startedAt: startedAt(0) });

const row = (pid, ageS) => ({ pid, ppid: 4, name: 'x.exe', command: '', ageS });
const settled = () => new Promise((resolve) => setImmediate(resolve));

/** A stand-in for `readTable`: every read waits for its `land` or `fail`. */
function heldReads() {
  const reads = [];
  const read = () => new Promise((land, fail) => reads.push({ land, fail }));
  return { read, reads };
}

/** Moves `Date` on without waiting; timers stay real. */
const clock = (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  return { pass: (ms) => t.mock.timers.setTime(Date.now() + ms) };
};

test('a miss is live, then judged', async () => {
  const { isLive, liveRuns, judgeOffMain, verdictsNow } = await freshLiveness();
  const ghost = ghostOf();
  const session = sessionOf();
  const { read, reads } = heldReads();
  let dead = 0;
  judgeOffMain({ read, onDead: () => (dead += 1) });

  assert.deepEqual(liveRuns([ghost, session]), [ghost, session], 'live at once');
  assert.equal(isLive(ghost), true);
  assert.equal(reads.length, 1, 'every run asked about shares one read');
  assert.deepEqual(verdictsNow(), [], 'a guess is not stored');

  reads[0].land([row(PID, 1)]);
  await settled();
  assert.equal(dead, 1);
  assert.equal(isLive(ghost), false);
  assert.equal(isLive(session), true);
  assert.equal(verdictsNow().length, 2);
  assert.equal(reads.length, 1);
  assert.equal(dead, 1, 'a later question repaints nothing');
});

test('a read that finds nobody dead repaints nothing', async () => {
  const { isLive, judgeOffMain } = await freshLiveness();
  const session = sessionOf();
  const { read, reads } = heldReads();
  judgeOffMain({ read, onDead: () => assert.fail('nobody died') });
  isLive(session);
  reads[0].land([row(PID, 1)]);
  await settled();
  assert.equal(isLive(session), true);
});

test('a pid not in the rows is asked about again', async (t) => {
  const { isLive, judgeOffMain, verdictsNow } = await freshLiveness();
  const ghost = ghostOf();
  const time = clock(t);
  const { read, reads } = heldReads();
  judgeOffMain({ read, onDead: () => {} });
  isLive(ghost);
  reads[0].land([row(4, 1)]);
  await settled();
  assert.equal(isLive(ghost), true);
  assert.deepEqual(verdictsNow(), []);
  assert.equal(reads.length, 1, 'rows this fresh answer for themselves');

  time.pass(10_000);
  assert.equal(isLive(ghost), true, 'rows 10 s old decide nothing');
  assert.equal(reads.length, 2);
  reads[1].land([row(PID, 1)]);
  await settled();
  assert.equal(isLive(ghost), false);
});

test('a failed read is not repeated for 60 s', async (t) => {
  const { isLive, judgeOffMain, verdictsNow } = await freshLiveness();
  const ghost = ghostOf();
  const time = clock(t);
  t.mock.method(console, 'error', () => {});
  const { read, reads } = heldReads();
  judgeOffMain({ read, onDead: () => assert.fail('a failed read judges nobody') });
  isLive(ghost);
  reads[0].fail(new Error('powershell gave no answer'));
  await settled();
  time.pass(MINUTE - 1);
  assert.equal(isLive(ghost), true);
  assert.deepEqual(verdictsNow(), []);
  assert.equal(reads.length, 1);
  time.pass(1);
  isLive(ghost);
  assert.equal(reads.length, 2, 'asked again after 60 s');
});

test('rows that took over a minute to land judge nobody', async (t) => {
  // The machine slept between the read and its landing: the ages are from before the sleep.
  const { isLive, judgeOffMain, verdictsNow } = await freshLiveness();
  const ghost = ghostOf();
  const time = clock(t);
  t.mock.method(console, 'error', () => {});
  const { read, reads } = heldReads();
  judgeOffMain({ read, onDead: () => assert.fail('old rows judge nobody') });
  isLive(ghost);
  time.pass(MINUTE + 1);
  reads[0].land([row(PID, 1)]);
  await settled();
  assert.equal(isLive(ghost), true);
  assert.deepEqual(verdictsNow(), []);
});

test('a repaint that throws loses no verdict and stops no read', async (t) => {
  const { isLive, judgeOffMain } = await freshLiveness();
  const ghost = ghostOf();
  const logged = t.mock.method(console, 'error', () => {});
  const { read, reads } = heldReads();
  judgeOffMain({ read, onDead: () => { throw new Error('the page is gone'); } });
  isLive(ghost);
  reads[0].land([row(PID, 1)]);
  await settled();
  assert.equal(isLive(ghost), false);
  assert.match(String(logged.mock.calls[0]?.arguments), /the page is gone/);
});

/** Counts the synchronous child processes started from here on, each really run. */
function countSyncReads(t) {
  const real = childProcess.execFileSync;
  const calls = [];
  childProcess.execFileSync = (...args) => (calls.push(args), real(...args));
  syncBuiltinESMExports();
  t.after(() => {
    childProcess.execFileSync = real;
    syncBuiltinESMExports();
  });
  return calls;
}

test('a process that never opted in reads as before', async (t) => {
  const { isLive } = await freshLiveness();
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  t.after(() => child.kill());
  await new Promise((resolve) => child.once('spawn', resolve));
  const ghost = ghostOf(child.pid);
  const other = { pid: child.pid, startedAt: startedAt(9 * MINUTE) };
  const calls = countSyncReads(t);
  assert.equal(isLive(ghost), false);
  assert.equal(isLive(other), false);
  assert.equal(isLive(ghost), false);
  assert.equal(calls.length, 1, 'one read, on this thread');
  assert.equal(calls[0][2].timeout, 30_000, 'and it cannot hang for good (L6)');
});

test('the view worker is told the verdicts and reads nothing', async (t) => {
  const main = await freshLiveness();
  const worker = await freshLiveness();
  const ghost = ghostOf();
  const { read, reads } = heldReads();
  main.judgeOffMain({ read, onDead: () => {} });
  const calls = countSyncReads(t);

  worker.useVerdicts(main.verdictsNow());
  assert.equal(worker.isLive(ghost), true, 'a miss is live');
  main.isLive(ghost);
  reads[0].land([row(PID, 1)]);
  await settled();
  worker.useVerdicts(main.verdictsNow());
  assert.equal(worker.isLive(ghost), false);
  worker.useVerdicts([]);
  assert.equal(worker.isLive(ghost), true, 'what main no longer holds is not remembered');
  assert.equal(calls.length, 0);
});
