/**
 * deck-never-blocks S2 (spec 1; E3-E7, L6-L9): the deck's timers and its start wait for the process list instead of
 * reading it in place, and each decides on what is stored once the list is in. Every read here is a promise the test
 * answers by hand, so what happens during it is the test's to say. Only processes a test spawned are ever stopped.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn as spawnChild, spawnSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { IDLE_MS, holdIdle } from '../idle.mjs';
import { KIND_GATE2, SIGN_OFF } from '../items.mjs';
import { holdLanding, landDir } from '../land-child.mjs';
import { reconcileLanders } from '../lander.mjs';
import { adoptLandings, startLanding } from '../landing.mjs';
import { offMain } from '../off-main.mjs';
import { reapStalled } from '../stalled-waits.mjs';
import { readLander, writeLander } from '../store-landers.mjs';
import { LANDING_INTERRUPTED, addReply, beginLanding, listItems, postItem, registerRun, setSlices } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';
import { agentSpawn } from './lib/agent-spawn.mjs';

const MIN = 60_000;
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A list read the test answers: `table()` counts and waits, `land(rows)` and `fail(why)` answer every read out. */
function aRead() {
  const waiting = [];
  const read = {
    count: 0,
    table: () => {
      read.count += 1;
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    land: (rows) => waiting.splice(0).forEach(({ resolve }) => resolve(rows)),
    fail: (why) => waiting.splice(0).forEach(({ reject }) => reject(new Error(why))),
  };
  return read;
}

function scratch(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pilot-timers-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function aRepo(t) {
  const repo = scratch(t, 'repo');
  fs.mkdirSync(path.join(repo, '.git'));
  return repo;
}

/** A gate2 signed in `repo`, its ticket's run record naming a worktree of it. */
function aSigned(t, repo) {
  const worktree = scratch(t, 'wt');
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${repo.replace(/\\/g, '/')}/.git/worktrees/feat-x\n`);
  const evidence = withTicket({ pr: '#16', sha: '0305827' }, repo, 'yellow');
  setSlices(registerRun({ repo, pid: process.pid }).id, [], undefined, { slug: `x-${evidence.ticket.slice(4)}`, ticket: evidence.ticket, worktree });
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, author: 'qa', ...evidence });
  addReply(gate.id, SIGN_OFF);
  return { id: gate.id, worktree };
}

const landingOf = (id) => listItems().find((item) => item.id === id).landing;

/** A spawn whose children are recorded and never run. */
function aSpawn() {
  const calls = [];
  const spawn = () => {
    const child = Object.assign(new EventEmitter(), { pid: 900_000 + calls.length, stdout: null, stderr: null });
    calls.push(child);
    return child;
  };
  return { calls, spawn };
}

/** A land the last daemon started: a live process of this test's own, stored running with its pid; and its row in the list. */
function aLiveLand(t, gate) {
  const child = spawnChild(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  t.after(() => child.kill());
  beginLanding(gate.id, { worktree: gate.worktree });
  holdLanding(gate.id, child.pid);
  return { child, row: { pid: child.pid, ppid: 1, name: 'node.exe', command: 'node /x/bin/pilot.mjs land', ageS: 0 } };
}

const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;

/** The store with a lander recorded by an earlier daemon and still alive, `ranMs` after its last move. */
function aRecordedLander(t, ranMs) {
  tempDeck(t);
  const repo = aRepo(t);
  aSigned(t, repo);
  const now = Date.now();
  const startedAt = new Date(now - ranMs).toISOString();
  writeLander(repo, { pid: 4242, startedAt, lastMoveAt: startedAt, moveless: 0 });
  const { calls, spawn } = agentSpawn();
  const killed = [];
  const read = aRead();
  const claude = path.resolve(os.tmpdir(), 'no-such-claude', process.platform === 'win32' ? 'claude.exe' : 'claude');
  const deps = {
    now: () => now, alive: (pid) => pid === 4242, read: read.table, kill: (pid) => killed.push(pid),
    spawn, env: { PATH: '' }, claude, home: scratch(t, 'home'),
  };
  const row = (ageMs) => ({ pid: 4242, ppid: 1, name: 'claude.exe', command: 'claude', ageS: ageMs / 1000 });
  return { repo, calls, killed, read, deps, row };
}

test('a tick with no list kills nothing and starts nothing', async (t) => {
  await t.test('its own lander is kept once the list is in', async (t) => {
    const { calls, killed, read, deps, row } = aRecordedLander(t, 5 * MIN);
    const tick = reconcileLanders(deps);
    assert.deepEqual([calls.length, killed], [0, []], 'left alone while the list is out');
    read.land([row(5 * MIN)]);
    await tick;
    assert.deepEqual([calls.length, killed], [0, []], 'and kept by the rows');
  });

  await t.test("a number that is another program's is replaced, once", async (t) => {
    const { repo, calls, killed, read, deps, row } = aRecordedLander(t, 5 * MIN);
    const tick = reconcileLanders(deps);
    assert.equal(calls.length, 0);
    read.land([row(2 * MIN)]);
    await tick;
    assert.equal(calls.length, 1, 'one fresh lander');
    assert.equal(readLander(repo).pid, calls[0].child.pid);
    assert.deepEqual(killed, [], "the other program's process is never touched");
  });

  await t.test('a hung one is killed only on the rows', async (t) => {
    const { calls, killed, read, deps, row } = aRecordedLander(t, 61 * MIN);
    const tick = reconcileLanders(deps);
    assert.deepEqual(killed, [], 'not before the list is in');
    read.land([row(61 * MIN)]);
    await tick;
    assert.deepEqual([calls.length, killed], [0, [4242]]);
  });

  await t.test('one that moves during the read is not killed', async (t) => {
    const { repo, killed, read, deps, row } = aRecordedLander(t, 61 * MIN);
    const tick = reconcileLanders(deps);
    writeLander(repo, { ...readLander(repo), lastMoveAt: new Date(deps.now()).toISOString() });
    read.land([row(61 * MIN)]);
    await tick;
    assert.deepEqual(killed, []);
  });

  await t.test('a list that fails, or lands after the machine slept, changes nothing', async (t) => {
    t.mock.method(console, 'error', () => {});
    const { calls, killed, read, deps, row } = aRecordedLander(t, 61 * MIN);
    const failed = reconcileLanders(deps);
    read.fail('powershell gone');
    await failed;
    let now = deps.now();
    const slept = reconcileLanders({ ...deps, now: () => now });
    now += 60 * MIN;
    read.land([row(121 * MIN)]);
    await slept;
    assert.deepEqual([calls.length, killed], [0, []]);
  });
});

test('a tick waits for its own last read', async (t) => {
  const { read, deps, row } = aRecordedLander(t, 5 * MIN);
  const first = reconcileLanders(deps);
  const second = reconcileLanders(deps); // awaited only once the read is in, so a second read fails here and never hangs
  assert.equal(read.count, 1, 'the second tick started no read');
  read.land([row(5 * MIN)]);
  await Promise.all([first, second]);
  const third = reconcileLanders(deps);
  assert.equal(read.count, 2, 'the next one reads again');
  read.land([row(5 * MIN)]);
  await third;
});

test('a request during the idle read keeps the deck open', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const during = async (change) => {
    const read = aRead();
    const seen = { lastRequestAt: 0, landings: 0 };
    let closed = 0;
    const stop = holdIdle({ lastRequestAt: () => seen.lastRequestAt, landings: () => seen.landings, table: read.table, onIdle: () => closed++, now: () => IDLE_MS, intervalMs: 10 });
    t.mock.timers.tick(10);
    t.mock.timers.tick(10);
    assert.equal(read.count, 1, 'a tick during the read starts no second one');
    change(seen, stop);
    read.land([]);
    await settle();
    t.mock.timers.tick(10);
    stop();
    return closed;
  };
  assert.equal(await during((seen) => (seen.lastRequestAt = IDLE_MS)), 0, 'a request');
  assert.equal(await during((seen) => (seen.landings = 1)), 0, 'a landing');
  assert.equal(await during((_, stop) => stop()), 0, 'a check stopped meanwhile');
  assert.equal(await during(() => {}), 1, 'neither: closed, once');
});

test('a stalled wait is stopped off main', async (t) => {
  const table = [
    { pid: 10, ppid: 1, name: 'claude.exe', command: 'claude', ageS: 9000 },
    { pid: 11, ppid: 10, name: 'node.exe', command: 'node deck/client.mjs', ageS: 9000 },
    { pid: 12, ppid: 10, name: 'bash.exe', command: 'bash -c "until grep -q DONE out.log; do sleep 5; done"', ageS: 7200 },
  ];
  const scan = async (stop) => {
    const notes = [];
    const lines = await reapStalled({
      read: async () => table, runs: () => [{ pid: 11, repo: '/r' }], stop, note: (repo, line) => notes.push([repo, line]), holder: () => null,
    });
    return { lines, notes };
  };

  await t.test('the lines and notes are those of a stop made in place', async () => {
    const asked = [];
    const { lines, notes } = await scan(async (rows, given) => {
      asked.push([rows.map(({ pid }) => pid), given]);
      return ['stopped 12 shell /r (stalled 120 min)'];
    });
    assert.deepEqual(asked, [[[12], table]]);
    assert.deepEqual(lines, ['stopped 12 shell /r (stalled 120 min)']);
    assert.deepEqual(notes, [['/r', 'stopped stalled wait 12 "DONE" held by unknown for 120 min']]);
  });

  await t.test('a stop with no answer is said, and no stop is noted', async () => {
    const { lines, notes } = await scan(async () => { throw new Error('the worker stopped'); });
    assert.equal(lines.length, 1);
    assert.match(lines[0], /the worker stopped/);
    assert.deepEqual(notes, []);
  });

  await t.test('the job stops the process its row names', async (t) => {
    const child = spawnChild(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
    t.after(() => child.kill());
    const gone = once(child, 'exit');
    const row = { pid: child.pid, kind: 'shell', worktree: '/r', orphan: 'stalled 60 min' };
    const lines = await offMain('./stalled-waits.mjs', 'stopStalled', [row], [{ pid: child.pid, ppid: process.pid }]);
    assert.deepEqual(lines, [`stopped ${child.pid} shell /r (stalled 60 min)`]);
    await gone;
  });
});

test('a press during adoption is not interrupted', async (t) => {
  tempDeck(t);
  const stale = aSigned(t, aRepo(t));
  const dead = aSigned(t, aRepo(t));
  const pressed = aSigned(t, aRepo(t));
  const { row } = aLiveLand(t, stale);
  beginLanding(dead.id, { worktree: dead.worktree });
  holdLanding(dead.id, deadPid());
  const read = aRead();

  const adopted = adoptLandings({ table: read.table });
  assert.equal(read.count, 1);
  assert.equal(landingOf(stale.id).state, 'running', 'nothing is judged while the list is out');
  startLanding(pressed.id, { spawn: aSpawn().spawn, env: {}, clock: { setTimeout: () => undefined, clearTimeout: () => undefined } });
  read.land([{ ...row, command: 'node other.mjs' }]);
  await adopted;

  assert.equal(landingOf(pressed.id).state, 'running', 'begun during the read');
  assert.equal(landingOf(dead.id).line, LANDING_INTERRUPTED, 'stored before it, its pid dead');
  assert.equal(landingOf(stale.id).line, LANDING_INTERRUPTED, "stored before it, its pid another program's");
});

test('a list that cannot be read during adoption interrupts what was stored running', async (t) => {
  tempDeck(t);
  t.mock.method(console, 'error', () => {});
  const gate = aSigned(t, aRepo(t));
  aLiveLand(t, gate);
  const read = aRead();
  const adopted = adoptLandings({ table: read.table });
  read.fail('powershell gone');
  await adopted;
  assert.equal(landingOf(gate.id).line, LANDING_INTERRUPTED);
});

test('a queued landing starts after the sweep', async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const first = aSigned(t, repo);
  const second = aSigned(t, repo);
  const { row } = aLiveLand(t, first);
  startLanding(second.id, { spawn: aSpawn().spawn, env: {} });
  assert.equal(landingOf(second.id).state, 'queued');
  const read = aRead();
  const { calls, spawn } = aSpawn();

  const adopted = adoptLandings({ table: read.table, spawn, env: {}, clock: { setInterval, clearInterval, setTimeout: () => undefined, clearTimeout: () => undefined } });
  await settle();
  assert.equal(landingOf(second.id).state, 'queued', 'not while the one before it is unjudged');
  read.land([{ ...row, command: 'node other.mjs' }]);
  await adopted;

  assert.equal(landingOf(first.id).line, LANDING_INTERRUPTED);
  assert.equal(landingOf(second.id).state, 'running');
  assert.equal(calls.length, 1, 'started once');
});

/** The daemon's start-up turns in the test's hands: `asked` names each, `give()` hands out the oldest. */
function theTurns() {
  const waiting = [];
  const asked = [];
  const turn = (name) => {
    asked.push(name);
    return new Promise((resolve) => waiting.push(resolve));
  };
  return { asked, turn, give: async () => { waiting.shift()(); await settle(); } };
}

test('a press while the sweep waits for its turn is not interrupted', async (t) => {
  tempDeck(t);
  const lost = aSigned(t, aRepo(t));
  const pressed = aSigned(t, aRepo(t));
  beginLanding(lost.id, { worktree: lost.worktree });
  const { asked, turn, give } = theTurns();
  const told = [];

  const adopted = adoptLandings({ table: () => [], turn, announce: (source) => told.push(source) });
  assert.deepEqual(asked, ['landings']);
  assert.equal(landingOf(lost.id).state, 'running', 'nothing is written before its turn');
  startLanding(pressed.id, { spawn: aSpawn().spawn, env: {}, clock: { setTimeout: () => undefined, clearTimeout: () => undefined } });
  await give();
  assert.deepEqual(told, ['landing-interrupted'], 'a page open by now repaints');
  await give();
  await adopted;

  assert.equal(landingOf(lost.id).line, LANDING_INTERRUPTED);
  assert.equal(landingOf(pressed.id).state, 'running');
});

test('a queued landing starts on a turn of its own, after the sweep', async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const [first, second] = [aSigned(t, repo), aSigned(t, repo)];
  beginLanding(first.id, { worktree: first.worktree });
  startLanding(second.id, { spawn: aSpawn().spawn, env: {} });
  const { asked, turn, give } = theTurns();
  const { calls, spawn } = aSpawn();

  const adopted = adoptLandings({ table: () => [], turn, spawn, env: {}, clock: { setTimeout: () => undefined, clearTimeout: () => undefined } });
  await give();
  assert.equal(landingOf(first.id).line, LANDING_INTERRUPTED);
  assert.deepEqual([asked, landingOf(second.id).state, calls.length], [['landings', 'queued'], 'queued', 0]);
  await give();
  await adopted;
  assert.deepEqual([landingOf(second.id).state, calls.length], ['running', 1]);
});

test("a landing that ends during its limit's read is not stopped", async (t) => {
  tempDeck(t);
  const gate = aSigned(t, aRepo(t));
  const { child, row } = aLiveLand(t, gate);
  fs.mkdirSync(landDir(gate.id), { recursive: true });
  fs.writeFileSync(path.join(landDir(gate.id), 'out'), 'landed feat/x on pilot at 1a2b3c4\n');
  const read = aRead();
  const stopped = [];
  let limit;
  const clock = { setInterval: () => undefined, clearInterval: () => undefined, setTimeout: (fn) => (limit = fn), clearTimeout: () => undefined };

  const adopted = adoptLandings({ table: read.table, clock, stop: (pid) => stopped.push(pid) });
  read.land([row]);
  await settle();
  limit();
  const gone = once(child, 'exit');
  child.kill();
  await gone;
  read.land([row]); // the list still names it: it was read before the end
  await adopted;

  assert.deepEqual(stopped, []);
  assert.equal(landingOf(gate.id).state, 'landed');
  assert.equal(landingOf(gate.id).sha, '1a2b3c4');
});
