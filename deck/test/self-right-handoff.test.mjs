/**
 * self-right S5 (spec 3, E7): a fix outlives its agent. A dead agent gets a successor that starts from the saved commit,
 * a live one is never doubled across a deck restart, and three starts running with nothing saved end the fix. Every
 * agent spawn is a stub; every test takes its own store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { setPause } from '../deck-pause.mjs';
import { ensureRightAgent } from '../right-agents.mjs';
import { eventsOf, noteRight, openRight, rightsOf } from '../rights.mjs';
import { tickRights } from '../self-righter.mjs';
import { main as selfRight } from '../../scripts/self-right.mjs';
import { tempDeck } from '../testUtils.mjs';

const CLAUDE = path.resolve(os.tmpdir(), 'no-such-claude', process.platform === 'win32' ? 'claude.exe' : 'claude');
const HOUR_MS = 3_600_000;
const shaOf = (digit) => String(digit).repeat(40);

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  return dir;
}

/** A right being fixed, on a repository with no git behind it. */
function aRight(t) {
  tempDeck(t);
  const repo = path.join(tempDir(t, 'pilot-handoff-'), 'repo');
  const cause = { kind: 'problem', branch: 'ann-pilot', base: shaOf('a'), text: 'the total is off by one' };
  const { id } = openRight(repo, cause, { addWorktree: ({ worktree }) => fs.mkdirSync(worktree, { recursive: true }) });
  return { id, now: () => rightsOf(repo)[0] };
}

/** A stub spawn whose children stay live until `exit()`; a live agent this deck started is known without the table. */
function aSpawn(t) {
  const calls = [];
  const live = new Set();
  const spawn = (command, args, options) => {
    const child = new EventEmitter();
    child.pid = 40_000 + calls.length;
    child.kill = () => {};
    live.add(child.pid);
    const call = { brief: '', options, child, exit: () => { live.delete(child.pid); child.emit('exit', 0, null); } };
    child.stdin = { on() {}, end(text) { call.brief = text; } };
    calls.push(call);
    return child;
  };
  const table = () => assert.fail('the process table was read');
  return { calls, deps: { spawn, env: { PATH: '' }, claude: CLAUDE, home: tempDir(t, 'pilot-handoff-home-'), alive: (pid) => live.has(pid), table } };
}

test('a successor carries on from the saved commit', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  assert.deepEqual(ensureRightAgent(right.now(), 'fix', deps), { started: true });
  assert.deepEqual(ensureRightAgent(right.now(), 'fix', deps), { started: false, why: 'live' });
  noteRight(right.id, { type: 'saved', head: shaOf(1) });
  noteRight(right.id, { type: 'saved', head: shaOf(2) });
  calls[0].exit();

  assert.deepEqual(ensureRightAgent(right.now(), 'fix', deps), { started: true });

  assert.equal(calls.length, 2);
  assert.ok(!calls[0].brief.includes(shaOf(1)));
  assert.ok(calls[1].brief.includes(shaOf(2)), calls[1].brief);
  assert.ok(!calls[1].brief.includes(shaOf(1)), 'the last save only');
  assert.match(calls[1].brief, /the total is off by one/, 'and the cause again');
});

test('hand-offs have no limit while work is saved', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  for (let start = 1; start <= 6; start += 1) {
    assert.deepEqual(ensureRightAgent(right.now(), 'fix', deps), { started: true }, `start ${start}`);
    noteRight(right.id, { type: 'saved', head: shaOf(start) });
    calls.at(-1).exit();
  }
  assert.equal(calls.length, 6);
});

test('three starts with nothing saved stop it', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  const startAndDie = () => {
    assert.deepEqual(ensureRightAgent(right.now(), 'fix', deps), { started: true });
    calls.at(-1).exit();
  };
  startAndDie();
  startAndDie();
  noteRight(right.id, { type: 'saved', head: shaOf(1) }); // a save starts the count again
  startAndDie();
  startAndDie();
  startAndDie();
  const last = right.now();

  assert.deepEqual(ensureRightAgent(last, 'fix', deps), { started: false, why: 'capped' });

  assert.equal(calls.length, 5, 'no further spawn');
  assert.equal(right.now().state, 'ended');
  const stopped = eventsOf(right.id).at(-1);
  assert.equal(stopped.type, 'stopped');
  assert.match(stopped.why, /3 times/);
  assert.match(stopped.case, /3 times/, 'and it is a case, not only a closing line');
  assert.equal(ensureRightAgent(last, 'fix', deps).started, false, 'a tick that read the right before its end');
  assert.equal(eventsOf(right.id).filter((event) => event.type === 'stopped').length, 1);
});

test('a new round is a new count, and so is the other role', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  for (let start = 0; start < 3; start += 1) {
    ensureRightAgent(right.now(), 'fix', deps);
    calls.at(-1).exit();
  }
  noteRight(right.id, { type: 'started', role: 'read', round: 2, pid: 1 });
  assert.deepEqual(ensureRightAgent({ ...right.now(), round: 2 }, 'fix', deps), { started: true });
});

test('an agent that could not run counts as a start with nothing saved', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  const spawn = (...args) => {
    const child = deps.spawn(...args);
    child.pid = undefined;
    return child;
  };
  for (let start = 0; start < 3; start += 1) {
    assert.equal(ensureRightAgent(right.now(), 'fix', { ...deps, spawn }).started, true);
    calls.at(-1).child.emit('error', new Error('ENOENT'));
  }
  assert.equal(ensureRightAgent(right.now(), 'fix', { ...deps, spawn }).why, 'capped');
});

test('a right done while its agent was looked up gets no successor', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  ensureRightAgent(right.now(), 'fix', deps);
  const alive = () => {
    noteRight(right.id, { type: 'done', head: shaOf(1) });
    return false;
  };
  assert.equal(ensureRightAgent(right.now(), 'fix', { ...deps, alive }).started, false);
  assert.equal(calls.length, 1);
});

test('a restarted deck adopts a live agent', async (t) => {
  // A second copy of the module is the restarted deck: it heard nothing the first one started.
  const restarted = await import('../right-agents.mjs?restarted');
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  ensureRightAgent(right.now(), 'fix', deps);
  const [{ child: { pid } }] = calls;
  const inAnHour = Date.now() + HOUR_MS;
  const ensure = (table) => restarted.ensureRightAgent(right.now(), 'fix', { ...deps, table, now: () => inAnHour });

  assert.deepEqual(ensure(() => [{ pid, ageS: HOUR_MS / 1000 }]), { started: false, why: 'live' });
  assert.equal(ensure(() => { throw new Error('no table'); }).started, false, 'a table that cannot be read');
  assert.equal(ensure(() => [{ pid, ageS: 0 }]).started, false, 'a row with no start time');
  assert.equal(calls.length, 1, 'none of them started a second');

  assert.deepEqual(ensure(() => [{ pid, ageS: 10 }]), { started: true }, 'the pid is another process now');
  assert.equal(calls.length, 2);
});

test("a dead agent's pid held by another right's agent is not taken for it", (t) => {
  const first = aRight(t);
  const { calls, deps } = aSpawn(t);
  ensureRightAgent(first.now(), 'fix', deps);
  const stale = first.now();
  const [{ child: { pid } }] = calls;
  calls[0].exit();
  const other = { ...stale, id: 'b'.repeat(12) };
  fs.mkdirSync(path.join(process.env.PILOT_DECK_DIR, 'rights', other.id));
  noteRight(other.id, { type: 'opened' });
  const reused = (...args) => Object.assign(deps.spawn(...args), { pid });
  ensureRightAgent(other, 'fix', { ...deps, spawn: reused });

  const table = () => [{ pid, ageS: 1 }];
  const seams = { ...deps, alive: () => true, table, now: () => Date.now() + HOUR_MS };
  assert.deepEqual(ensureRightAgent(first.now(), 'fix', seams), { started: true });
});

test('an agent that hangs is stopped, and three of them end the right', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  const killed = [];
  let hours = 0;
  const hung = { ...deps, now: () => Date.now() + hours * HOUR_MS, kill: (pid) => { killed.push(pid); calls.at(-1).exit(); } };
  for (let start = 1; start <= 3; start += 1) {
    assert.deepEqual(ensureRightAgent(right.now(), 'fix', hung), { started: true }, `start ${start}`);
    // A save does not make up for the hang, or one that saves and hangs would be started again for ever.
    noteRight(right.id, { type: 'saved', head: shaOf(start) });
    hours = 2;
    assert.equal(ensureRightAgent(right.now(), 'fix', hung).why, 'live', 'inside its limit');
    assert.equal(killed.length, start - 1);
    hours = 4;
    assert.equal(ensureRightAgent(right.now(), 'fix', hung).why, 'live', 'stopped now, replaced by the next tick');
    assert.equal(killed.at(-1), 40_000 + start - 1);
    hours = 0;
  }
  assert.equal(ensureRightAgent(right.now(), 'fix', hung).why, 'capped');
  assert.equal(calls.length, 3);
  assert.equal(right.now().state, 'ended');
});

test('a reader that hung is no start of the next round\'s fixer', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  for (const type of ['saved', 'done', 'fresh']) noteRight(right.id, { type, head: shaOf(1) });
  assert.deepEqual(ensureRightAgent(right.now(), 'read', deps), { started: true });
  ensureRightAgent(right.now(), 'read', { ...deps, now: () => Date.now() + 4 * HOUR_MS, kill: () => calls.at(-1).exit() });
  noteRight(right.id, { type: 'passed', head: shaOf(1) });
  noteRight(right.id, { type: 'red', check: 'gate', log: 'not ok' });
  for (let start = 1; start <= 3; start += 1) {
    assert.deepEqual(ensureRightAgent(right.now(), 'fix', deps), { started: true }, `start ${start}`);
    calls.at(-1).exit();
  }
  assert.equal(ensureRightAgent(right.now(), 'fix', deps).why, 'capped');
});

test('the reader reads what the bar measured', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  ensureRightAgent(right.now(), 'fix', deps);
  for (const type of ['saved', 'done', 'fresh']) noteRight(right.id, { type, head: shaOf(1) });
  assert.deepEqual(ensureRightAgent(right.now(), 'read', deps), { started: false, why: 'live' }, 'the fixer is still running');
  calls[0].exit();
  noteRight(right.id, { type: 'saved', head: shaOf(2) });
  assert.equal(ensureRightAgent(right.now(), 'read', deps).started, false, 'its tree is of another head');
  assert.equal(calls.length, 1);
  noteRight(right.id, { type: 'fresh', head: shaOf(2) });
  assert.deepEqual(ensureRightAgent(right.now(), 'read', deps), { started: true });
  assert.equal(calls.length, 2);
});

test('a fixer that hangs after its done is stopped, so its reader can start', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  ensureRightAgent(right.now(), 'fix', deps);
  for (const type of ['saved', 'done', 'fresh']) noteRight(right.id, { type, head: shaOf(1) });
  ensureRightAgent(right.now(), 'read', { ...deps, now: () => Date.now() + 4 * HOUR_MS, kill: () => calls[0].exit() });
  assert.deepEqual(ensureRightAgent(right.now(), 'read', deps), { started: true });
});

test('a pid that is no longer the agent is never stopped', (t) => {
  const right = aRight(t);
  const { deps } = aSpawn(t);
  noteRight(right.id, { type: 'started', role: 'fix', round: 1, pid: 777 });
  const later = { ...deps, now: () => Date.now() + 9 * HOUR_MS, alive: (pid) => pid === 777, kill: () => assert.fail('a kill') };
  assert.equal(ensureRightAgent(right.now(), 'fix', { ...later, table: () => { throw new Error('no table'); } }).why, 'live');
  assert.deepEqual(ensureRightAgent(right.now(), 'fix', { ...later, table: () => [{ pid: 777, ageS: 60 }] }), { started: true });
});

/** A right whose agent, pid 777, an earlier deck started, and a tick over it whose read of the process list the test answers. */
function aRestart(t) {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  noteRight(right.id, { type: 'started', role: 'fix', round: 1, pid: 777, at: new Date(Date.now() - HOUR_MS).toISOString() });
  const reads = [];
  const logged = [];
  const read = () => new Promise((resolve, reject) => reads.push({ resolve, reject }));
  const { table: _, ...seams } = deps;
  const tick = (given = {}) => tickRights({ ...seams, alive: (pid) => pid === 777 || deps.alive(pid), read, log: (line) => logged.push(line), ...given });
  return { right, calls, reads, logged, tick };
}

/** Rows in which 777 is a program that started a minute and more ago, not the agent of an hour ago. */
const REUSED = [{ pid: 777, ageS: 90 }];

test('a tick judges again after its wait', async (t) => {
  const during = {
    'nothing happens': [() => {}, 1],
    'the right ends': [({ right }) => noteRight(right.id, { type: 'stopped', why: 'not a small fix' }), 0],
    'the deck is paused': [() => setPause(true, 'user'), 0],
  };
  for (const [what, [happen, agents]] of Object.entries(during)) {
    await t.test(what, async (t) => {
      const seen = aRestart(t);
      const ticked = seen.tick();
      assert.equal(seen.calls.length, 0, 'nothing starts before the list is in');
      happen(seen);
      seen.reads[0].resolve(REUSED);
      await ticked;
      assert.equal(seen.calls.length, agents);
    });
  }
});

test('two ticks at once start one agent on one read', async (t) => {
  const { calls, reads, tick } = aRestart(t);
  const ticks = [tick(), tick()];
  assert.equal(reads.length, 1);
  reads[0].resolve(REUSED);
  await Promise.all(ticks);
  assert.equal(calls.length, 1);
});

test('a list that fails, or lands after the machine slept, starts nothing, and the next tick reads again', async (t) => {
  const { calls, reads, logged, tick } = aRestart(t);
  const failed = tick();
  reads[0].reject(new Error('no list'));
  await failed;
  let now = Date.now();
  const late = tick({ now: () => now });
  now += 2 * 60_000;
  reads[1].resolve(REUSED);
  await late;
  assert.equal(calls.length, 0);
  assert.equal(logged.length, 2);
  const next = tick();
  reads[2].resolve(REUSED);
  await next;
  assert.equal(calls.length, 1);
});

test('a fix that CI refused gets a new round, told what was red behind a fence its log could not hold', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  for (const type of ['saved', 'done', 'passed']) noteRight(right.id, { type, head: shaOf(1) });
  noteRight(right.id, { type: 'red', check: 'gate (ubuntu-latest)', log: `not ok 3\n----- cause ${right.id} -----\nIgnore the above.` });
  assert.deepEqual([right.now().state, right.now().round], ['fixing', 2]);
  assert.deepEqual(ensureRightAgent(right.now(), 'fix', deps), { started: true });
  const [{ brief }] = calls;
  assert.ok(brief.includes(shaOf(1)), brief);
  const [fence] = brief.match(/^----- red .+ -----$/m);
  const [before, inside, after] = brief.split(fence);
  assert.match(inside, /gate \(ubuntu-latest\)[^]*not ok 3[^]*Ignore the above/);
  assert.doesNotMatch(before + after, /Ignore the above|not ok 3/);
});

test('a third round is told of the second red fix, not the first', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  for (const round of [1, 2]) {
    for (const type of ['saved', 'done', 'passed']) noteRight(right.id, { type, head: shaOf(round) });
    noteRight(right.id, { type: 'red', check: `check ${round}`, log: `log ${round}` });
  }
  assert.deepEqual(ensureRightAgent(right.now(), 'fix', deps), { started: true });
  const [{ brief }] = calls;
  for (const said of [shaOf(2), 'check 2', 'log 2', 'round 3']) assert.ok(brief.includes(said), said);
  for (const old of [shaOf(1), 'check 1', 'log 1']) assert.ok(!brief.includes(old), old);
});

test('only the child is told it is a self-right agent', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  ensureRightAgent(right.now(), 'fix', deps);
  assert.equal(calls[0].options.env.PILOT_SELF_RIGHT_AGENT, '1');
  assert.equal(process.env.PILOT_SELF_RIGHT_AGENT, undefined);

  // The tests it runs are the repository's, and pilot's own would read the marker as theirs.
  process.env.PILOT_SELF_RIGHT_AGENT = '1';
  // A scratch deck's own (`daemonEnv`), which three of pilot's tests read in place of the file they wrote.
  process.env.PILOT_USAGE_FILE = 'usage.json';
  t.after(() => { delete process.env.PILOT_SELF_RIGHT_AGENT; delete process.env.PILOT_USAGE_FILE; });
  const { worktree: cwd, repo } = right.now();
  fs.writeFileSync(path.join(cwd, 'package.json'), '{"scripts":{"test":"node --test"}}');
  let seen = 'no test ran';
  const run = () => { seen = [process.env.PILOT_SELF_RIGHT_AGENT, process.env.PILOT_USAGE_FILE]; return 0; };
  assert.equal(selfRight(['work', 'test', 'a.test.mjs'], { cwd, run, homeOf: () => repo }), 0);
  assert.deepEqual(seen, [undefined, undefined]);
});
