/**
 * S5 of landing-fixes: each test run of a landing has its own limit (spec 11, 12; L9). Real processes, each of which
 * ends by itself within 30 s.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { git } from './lib/land-repos.mjs';
import { scratch } from './lib/scratch.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { lateLine, limitedRun, stopRun } = await import('../limited-run.mjs');
const { mergeIntoPilot } = await import('../sync.mjs');

const HANG = 'setTimeout(() => {}, 30000);';

/** A shell command running a script of `text` on `args`; `&&` keeps a Linux shell from becoming the node. */
function script(t, text, ...args) {
  const file = path.join(scratch(t), 'script.mjs');
  fs.writeFileSync(file, `import fs from 'node:fs';\n${text}`);
  return `node "${file}" ${args.map((arg) => `"${arg}"`).join(' ')} && echo done`;
}

function run(t, command, limitMs, env = process.env, quietMs = undefined) {
  const cwd = scratch(t);
  const fd = fs.openSync(path.join(cwd, 'log'), 'w');
  try {
    const ran = limitedRun(command, { cwd, env, fd, limitMs, quietMs });
    return { ...ran, output: fs.readFileSync(path.join(cwd, 'log'), 'utf8') };
  } finally {
    fs.closeSync(fd);
  }
}

test('a hung run is stopped whole', (t) => {
  const file = path.join(scratch(t), 'pids');
  const hang = script(t, `import { spawn } from 'node:child_process';
const [, self, file, more] = process.argv;
fs.appendFileSync(file, process.ppid + ' ' + process.pid + ' ');
if (more) spawn(process.execPath, [self, file], { stdio: 'inherit' });
${HANG}`, file, 'more');

  const { status, error } = run(t, hang, 4000);

  const pids = [...new Set(fs.readFileSync(file, 'utf8').trim().split(' ').map(Number))];
  assert.deepEqual([status, error?.code, pids.length], [null, 'ETIMEDOUT', 3], 'the shell and two nodes');
  for (const pid of pids) assert.throws(() => process.kill(pid, 'SIGKILL'), { code: 'ESRCH' }, `${pid} is gone`);
  assert.match(error.message, /^ran past its \S+ min and was stopped$/);
});

test('a run that cannot be stopped says why', () => {
  const denied = () => { throw new Error('taskkill failed\nAccess is denied.\r\n'); };
  assert.equal(lateLine(30 * 60_000, denied), 'ran past its 30 min and could not be stopped (taskkill failed Access is denied.)');
});

test('a process that outlives the stop on Windows is named, one that is slow to leave is not', () => {
  const root = 2 ** 30; // no process has it
  const under = { platform: 'win32', settleMs: 300, kill: () => {}, read: () => [{ pid: process.ppid, ppid: root }, { pid: process.pid, ppid: process.ppid }] };
  let asked = 0;

  assert.throws(() => stopRun(root, under), { message: `still running: ${process.ppid}, ${process.pid}` });
  assert.equal(stopRun(root, { ...under, alive: () => (asked += 1) <= 3 }), '');
});

test('a process older than the one it names as its parent is not the run\'s', () => {
  const root = 2 ** 30; // its number was another program's before, whose child still runs
  const [mine, other] = [process.pid, process.ppid];
  const read = () => [{ pid: root, ppid: 1, ageS: 5 }, { pid: mine, ppid: root, ageS: 5 }, { pid: other, ppid: root, ageS: 9000 }];
  let handed;
  const unsure = stopRun(root, { platform: 'win32', settleMs: 300, read, kill: (pid, { table }) => (handed = table.map((each) => each.pid)), alive: (pid) => pid === other });

  assert.equal(unsure, '', 'not waited for');
  assert.deepEqual(handed, [root, mine], 'nor handed to the stop; one as old as its parent is');

  const kept = (parentS, childS) => {
    stopRun(root, { platform: 'linux', read: () => [{ pid: root, ppid: 1, ageS: parentS }, { pid: mine, ppid: root, ageS: childS }], kill: (pid, { table }) => (handed = table) });
    return handed.length === 2;
  };
  assert.deepEqual([kept(0, 600), kept(5, 6), kept(5, 7)], [true, true, false], 'a parent of unread age keeps its child, as does a second of rounding');
});

test('a run is stopped even when the process list cannot be read, and the line says what is not known', () => {
  const root = 2 ** 30; // no process has it
  const stopped = [];
  const read = () => { throw new Error('no list'); };
  const line = lateLine(30 * 60_000, () => stopRun(root, { read, kill: (pid) => stopped.push(pid) }));
  assert.deepEqual([line, stopped], ['ran past its 30 min and was stopped, but whether all of it ended is not known (no list)', [root]]);
});

test('waiting for a turn does not count', (t) => {
  const dir = scratch(t);
  const slot = path.join(dir, 'slot-0.json');
  fs.writeFileSync(slot, JSON.stringify({ pid: process.pid, dir: 'C:/other', since: '' }));
  // It frees the slot itself: off Windows a child that has ended reads as alive until this blocked process reaps it.
  const holder = spawn(process.execPath, ['-e', 'setTimeout(() => fs.rmSync(process.argv[1]), 7000)', slot], { stdio: 'ignore', windowsHide: true });
  t.after(() => holder.kill());
  const waits = script(t, `const { takeSlot } = await import(${JSON.stringify(new URL('../gate-slots.mjs', import.meta.url).href)});
takeSlot({ dir: process.argv[2], slots: 1, cwd: '.', wait: 20_000, env: { PILOT_CLOCK: process.env.PILOT_CLOCK } }).release();`, dir);
  const from = Date.now();

  assert.equal(run(t, waits, 4000, process.env, 4000).status, 0);
  assert.ok(Date.now() - from > 4000, 'it waited past the limit');
});

test('a wait stops the count of the total limit and does not start it again', (t) => {
  // A busy waiter's looks at its turn are seconds apart: between two touches of the clock it still waits.
  const works = (ms) => script(t, `const { landingStep, touchClock } = await import(${JSON.stringify(new URL('../limited-run.mjs', import.meta.url).href)});
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
await pause(${ms});
landingStep('waiting');
for (let look = 0; look < 3; look += 1) {
  await pause(2500);
  touchClock(process.env.PILOT_CLOCK);
}
landingStep('turn');
await pause(${ms});`);

  assert.equal(run(t, works(500), 4000).status, 0, 'the whole wait is free');
  assert.equal(run(t, works(3000), 4000).error?.limit, 'total', 'the work before the wait counts with the work after it');
});

test('a quiet run is stopped, a working one is not', (t) => {
  const prints = (ms) => script(t, `const end = Date.now() + ${ms};
while (Date.now() < end) {
  console.log('still working');
  await new Promise((resolve) => setTimeout(resolve, 500));
}`);

  const silent = run(t, script(t, HANG), undefined, process.env, 5000);
  assert.deepEqual([silent.status, silent.error.code, silent.error.limit], [null, 'ETIMEDOUT', 'quiet']);
  assert.match(silent.error.message, /^printed nothing for \S+ min and was stopped$/);

  assert.equal(run(t, prints(8000), undefined, process.env, 5000).status, 0, 'printed past the quiet limit');

  const endless = run(t, prints(30_000), 4000, process.env, 20_000);
  assert.deepEqual([endless.error?.code, endless.error?.limit], ['ETIMEDOUT', 'total'], 'one that hangs while printing meets the other limit');
  assert.match(endless.error.message, /^ran past its \S+ min and was stopped$/);
  assert.match(endless.output, /still working\r?\nstill working/, 'it kept printing');
});

test('a computer asleep for an hour stops nothing', (t) => {
  // The runner's clock alone jumps, at its third look.
  const jump = path.join(scratch(t), 'jump.mjs');
  fs.writeFileSync(jump, `const now = performance.now.bind(performance);
let looks = 0;
if (process.argv[1]?.endsWith('limited-run.mjs')) performance.now = () => now() + ((looks += 1) < 3 ? 0 : 3_600_000);
`);
  const env = { ...process.env, NODE_OPTIONS: `--import ${pathToFileURL(jump).href}` };

  assert.equal(run(t, script(t, 'setTimeout(() => {}, 5000);'), 60_000, env, 60_000).status, 0);
});

test("the landing's clock file comes back within 5 seconds, and the exit is the command's own", (t) => {
  const clock = path.join(scratch(t), 'clock');
  fs.writeFileSync(clock, '');
  const removes = script(t, `const file = process.argv[2];
fs.rmSync(file);
for (let i = 0; i < 50 && !fs.existsSync(file); i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
process.exit(fs.existsSync(file) ? 7 : 1);`, clock);

  assert.equal(run(t, removes, 20_000, { ...process.env, PILOT_CLOCK: clock }).status, 7);
});

/** Main's merge and the feature's: `merge(source, side)`. */
function landing(t, test, limitMs) {
  const { origin, work, sha } = gitFixture(t, 'limited-run', (dir) => {
    const seeded = seed(dir, [
      { branch: 'main', files: { 'main.txt': 'main\n' }, message: 'main' },
      { branch: 'hot', files: { 'hot.txt': 'hot\n' }, message: 'hot' },
      { branch: 'feat/x', from: 'main', files: { 'x.txt': 'x\n' }, message: 'x' },
    ], { pilot: 'main' });
    git(dir, 'clone', '-q', seeded.origin, path.join(dir, 'work'));
    return { ...seeded, work: path.join(dir, 'work') };
  });
  const merge = (source, label, side) => mergeIntoPilot({ cwd: work, source: sha[source], message: `Merge ${label}`, test, label, side, limitMs });
  return { main: () => merge('hot', 'main@1234567', 'ours'), feature: () => merge('feat/x', 'feat/x'), pilot: () => git(origin, 'log', '-1', '--format=%s', 'pilot') };
}

test("two runs that together pass the limit land, the landing's clock touched through both", (t) => {
  const { main, feature, pilot } = landing(t, script(t, 'setTimeout(() => {}, 4200);'), 8000);
  const clock = path.join(scratch(t), 'clock');
  process.env.PILOT_CLOCK = clock;
  t.after(() => delete process.env.PILOT_CLOCK); // the gate gives its tests none

  for (const merge of [main, feature]) {
    merge();
    assert.ok(Date.now() - fs.statSync(clock).mtimeMs < 4000, 'touched until the run ended');
  }
  assert.equal(pilot(), 'Merge feat/x');
  assert.equal(fs.readFileSync(clock, 'utf8'), 'testing main\ntesting feature\n', 'each run said what it tests (S6)');
});

test('the thread names the run that was stopped; nothing is pushed', (t) => {
  const { main, feature, pilot } = landing(t, script(t, HANG), 3000);

  for (const [merge, name] of [[main, 'main'], [feature, 'feat/x']]) {
    assert.throws(merge, { exitCode: 1, message: new RegExp(`^NOT synced: the test run of ${name} ran past its 0.05 min and was stopped; log \\S+\\.log; pilot not pushed$`) });
  }
  assert.equal(pilot(), 'main');
});
