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

import { ensureRightAgent } from '../right-agents.mjs';
import { eventsOf, noteRight, openRight, rightsOf } from '../rights.mjs';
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
  for (const said of ['the total is off by one', 'ann-pilot', shaOf(1)]) assert.ok(stopped.case.includes(said), stopped.case);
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

test('only the child is told it is a self-right agent', (t) => {
  const right = aRight(t);
  const { calls, deps } = aSpawn(t);
  ensureRightAgent(right.now(), 'fix', deps);
  assert.equal(calls[0].options.env.PILOT_SELF_RIGHT_AGENT, '1');
  assert.equal(process.env.PILOT_SELF_RIGHT_AGENT, undefined);

  // The tests it runs are the repository's, and pilot's own would read the marker as theirs.
  process.env.PILOT_SELF_RIGHT_AGENT = '1';
  t.after(() => { delete process.env.PILOT_SELF_RIGHT_AGENT; });
  const { worktree: cwd, repo } = right.now();
  let seen = 'no test ran';
  const run = () => { seen = process.env.PILOT_SELF_RIGHT_AGENT; return 0; };
  assert.equal(selfRight(['work', 'test', 'a.test.mjs'], { cwd, run, homeOf: () => repo }), 0);
  assert.equal(seen, undefined);
});
