'use strict';

/**
 * S4 of mac-linux (spec 2, 3; L4): a landing's and gc's trees die by the seam's one `killTree`.
 * Tests 1 and 2 kill a real `sh` and its two `sleep`s, so they run on POSIX only and rest on the
 * all-os CI job; 3 and 4 pass `platform` and fakes, so they rest on this test on any host.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');

const { isWindows, killStart, killTree } = require('../lib/platform.js');

const POSIX_ONLY = isWindows() && 'a real process tree is killed by signal on POSIX only';

const GIT_BASH = path.join(process.env.ProgramFiles ?? 'C:/Program Files', 'Git', 'bin', 'bash.exe');
const GIT_BASH_ONLY = !(isWindows() && fs.existsSync(GIT_BASH)) && 'Git Bash starts a program this way on Windows only';

/** Whether `pid` answers ESRCH to `kill(pid, 0)`. */
function gone(pid) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (err) {
    return err.code === 'ESRCH';
  }
}

/** Polls `check` until it holds or `ms` pass; never a fixed wait. */
async function until(check, ms = 10000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) return false;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return true;
}

/** A detached `sh` running two `sleep`s, with the pids of all three once the table shows them. */
async function aTree(t) {
  const { processTable } = await import('../../deck/procs.mjs');
  const sh = spawn('sh', ['-c', 'sleep 60 & sleep 60 & wait'], { detached: true, stdio: 'ignore' });
  t.after(() => {
    try {
      process.kill(-sh.pid, 'SIGKILL');
    } catch {
      // Already gone: the test killed it.
    }
  });
  let table = [];
  const sleeps = () => table.filter((row) => row.ppid === sh.pid).map((row) => row.pid);
  assert.ok(await until(() => (table = processTable()) && sleeps().length === 2), 'the two sleeps started');
  return { table, pids: [sh.pid, ...sleeps()] };
}

test('a detached tree is gone after a group kill', { skip: POSIX_ONLY }, async (t) => {
  const { pids } = await aTree(t);
  killTree(pids[0], { group: true });
  assert.ok(await until(() => pids.every(gone)), `every pid of ${pids} answers ESRCH`);
});

test('a tree is gone by its descendants without a group', { skip: POSIX_ONLY }, async (t) => {
  const { table, pids } = await aTree(t);
  killTree(pids[0], { table });
  assert.ok(await until(() => pids.every(gone)), `every pid of ${pids} answers ESRCH`);
});

test('a gone pid is not an error', () => {
  const failing = (code) => () => {
    throw Object.assign(new Error(`kill ${code}`), { code });
  };
  const table = [{ pid: 51, ppid: 50 }];
  assert.doesNotThrow(() => killTree(50, { platform: 'linux', group: true, signal: failing('ESRCH') }));
  assert.doesNotThrow(() => killTree(50, { platform: 'darwin', table, signal: failing('ESRCH') }));
  // Not ours to stop is not gone: EPERM reaches the caller, after the rest of the tree was tried.
  const tried = [];
  const denied = (pid) => {
    tried.push(pid);
    failing('EPERM')();
  };
  assert.throws(() => killTree(50, { platform: 'linux', table, signal: denied }), { code: 'EPERM' });
  assert.deepEqual(tried, [51, 50]);
  assert.throws(() => killTree(50, { platform: 'linux', group: true, signal: failing('EPERM') }), { code: 'EPERM' });
  // A table row that is not a pid to kill is skipped, so a stale table can never signal init.
  const signalled = [];
  killTree(50, { platform: 'linux', table: [{ pid: 1, ppid: 50 }, { pid: 52, ppid: 50 }], signal: (pid) => signalled.push(pid) });
  assert.deepEqual(signalled, [52, 50]);
  // Not a pid to kill is refused before any signal: -0 is the caller's own group, -1 every process.
  for (const bad of [0, 1, -1, undefined, 1.5]) {
    assert.throws(() => killTree(bad, { platform: 'linux', group: true, signal: () => assert.fail('signalled') }), RangeError);
  }
});

test('windows runs taskkill over the tree', () => {
  const ran = [];
  killTree(50, { platform: 'win32', group: true, exec: (cmd, args) => ran.push([cmd, ...args]), signal: () => assert.fail('no signal on win32') });
  assert.deepEqual(ran, [['taskkill', '/PID', '50', '/T', '/F']]);
});

test('windows: a gone pid is not an error, a denied one is', () => {
  // taskkill exits 128 for a pid that is gone and for one it was denied alike; the pid's absence decides.
  const exec = () => {
    throw Object.assign(new Error('Command failed: taskkill'), { status: 128 });
  };
  const gone = () => {
    throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
  };
  assert.doesNotThrow(() => killTree(50, { platform: 'win32', exec, signal: gone }));
  assert.throws(() => killTree(50, { platform: 'win32', exec, signal: () => true }), /Command failed/);
  const denied = () => {
    throw Object.assign(new Error('kill EPERM'), { code: 'EPERM' });
  };
  assert.throws(() => killTree(50, { platform: 'win32', exec, signal: denied }), /Command failed/);
});

/** A Git Bash holding `mark` that runs one `sleep`: its pid and the sleep's Windows pid, read once the sleep has replaced bash's copy. */
async function aBashSleep(t, mark) {
  const script = 'sleep 60 & p=$!; until [ "$(readlink /proc/$p/exe)" = /usr/bin/sleep ]; do :; done; cat /proc/$p/winpid; wait';
  const [name, value] = mark.split('=');
  const bash = spawn(GIT_BASH, ['-c', script], { env: { ...process.env, [name]: value }, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  let out = '';
  bash.stdout.on('data', (chunk) => (out += chunk));
  assert.ok(await until(() => /^\d+\s/.test(out)), 'the sleep started');
  const sleep = Number(out);
  t.after(() => [bash.pid, sleep].forEach((pid) => gone(pid) || killTree(pid)));
  return { bash: bash.pid, sleep };
}

test('windows: a program Git Bash started ends with its start, another start runs on', { skip: GIT_BASH_ONLY }, async (t) => {
  const startedAt = Date.now();
  const marks = [randomUUID(), randomUUID()].map((id) => `PILOT_TEST_START=${id}`);
  const [ours, other] = await Promise.all(marks.map((mark) => aBashSleep(t, mark)));
  killStart(ours.bash, marks[0], { startedAt });
  assert.ok(await until(() => gone(ours.bash) && gone(ours.sleep), 2000), 'the shell and its sleep are gone');
  assert.deepEqual([gone(other.bash), gone(other.sleep)], [false, false], 'the other start still runs');
});

/** A native program Git Bash's grep dies on: its environment fills a block larger than Git Bash can copy. */
async function anUnreadable(t, script) {
  const code = "for (let i = 0; i < 100; i++) process.env['BIG_' + i] = 'y'.repeat(30000); console.log(process.pid); setTimeout(() => {}, 60000)";
  const bash = spawn(GIT_BASH, ['-c', script, process.execPath, code], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  let out = '';
  bash.stdout.on('data', (chunk) => (out += chunk));
  assert.ok(await until(() => /^\d+\s/.test(out)), 'the program started');
  t.after(() => [bash.pid, Number(out)].forEach((pid) => gone(pid) || killTree(pid)));
}

test('windows: a program that cannot be read fails the stop only if it could be this start\'s', { skip: GIT_BASH_ONLY }, async (t) => {
  const before = Date.now();
  const mark = `PILOT_TEST_START=${randomUUID()}`;
  await anUnreadable(t, '("$0" -e "$1" &)');
  await until(() => Date.now() >= before + 4000);
  const ours = await aBashSleep(t, mark);
  let clock = 0;
  const opts = { now: () => (clock += 7_000), pause: () => {} };
  assert.throws(() => killStart(ours.bash, mark, { ...opts, startedAt: before }), /\/proc\/\d+: .*cmalloc/, 'it started after this start and its shell is gone: it may be ours');
  assert.ok(await until(() => gone(ours.sleep), 2000), 'what could be read is ended all the same');
  clock = 0;
  assert.doesNotThrow(() => killStart(ours.bash, mark, { ...opts, startedAt: Date.now() }), 'it ran before this start: it is not ours');
});

test('windows: a program that cannot be read is not this start\'s when its shell is another\'s', { skip: GIT_BASH_ONLY }, async (t) => {
  const startedAt = Date.now();
  const mark = `PILOT_TEST_START=${randomUUID()}`;
  const ours = await aBashSleep(t, mark);
  await anUnreadable(t, '"$0" -e "$1"; true');
  let clock = 0;
  killStart(ours.bash, mark, { startedAt, now: () => (clock += 7_000), pause: () => {} });
  assert.ok(await until(() => gone(ours.sleep), 2000), 'ours is ended, and the stop is not called failed');
});

test('windows: a start that cannot be shown to be over is an error', () => {
  const env = { CLAUDE_CODE_GIT_BASH_PATH: process.execPath }; // any file: the shell itself is the fake below
  const start = (answers) => {
    const ran = [];
    let clock = 0;
    const exec = (cmd, args, { env: given, timeout }) => {
      ran.push(cmd === 'taskkill' ? args[1] : 'pass');
      if (cmd === 'taskkill') return '';
      assert.ok(!('PILOT_TEST_START' in given) && timeout > 0, 'the pass is not marked itself, and is bounded');
      clock += 9_000;
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Error) throw answer;
      return answer;
    };
    return { ran, run: () => killStart(50, 'PILOT_TEST_START=a', { platform: 'win32', env: { ...env, PILOT_TEST_START: 'a' }, exec, now: () => clock, pause: () => {} }) };
  };
  const clean = start(['/proc/61\n', '']);
  clean.run();
  assert.deepEqual(clean.ran, ['50', 'pass', 'pass'], 'the tree first, then passes until one finds nothing');
  assert.throws(start(['/proc/61\n']).run, /still running after 30 s: \/proc\/61/);
  const unread = start([new Error('exit 4')]);
  assert.throws(unread.run, /exit 4/, 'a list that cannot be read is not an empty one');
  assert.deepEqual(unread.ran, ['50', 'pass', 'pass', 'pass', 'pass'], 'it is read again until the 30 s are over');
  const third = start([new Error('exit 4'), new Error('exit 4'), new Error('exit 4'), '']);
  third.run();
  assert.equal(third.ran.length, 5, 'three failed reads are no failed stop');
  const none = { platform: 'win32', env: {}, exec: () => '' };
  assert.throws(() => killStart(50, 'PILOT_TEST_START=a', none), /Git Bash was not found/);
});

test('off windows a start ends by its tree alone', () => {
  const signalled = [];
  killStart(50, 'PILOT_TEST_START=a', { platform: 'linux', table: [{ pid: 52, ppid: 50 }], signal: (pid) => signalled.push(pid), exec: () => assert.fail('no shell') });
  assert.deepEqual(signalled, [52, 50]);
});
