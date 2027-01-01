/**
 * A gone worktree is recreated off main, and a child is stopped off main (deck-never-blocks S4; L12, L13): the landing
 * is stored running before the recreate, so one repository never has two landings at once while it is out, and a child
 * past its limit settles once, after its stop. The recreate, the spawn and the stop are stubs but in the last test.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn as spawnChild } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { KIND_GATE2, SIGN_OFF } from '../items.mjs';
import { holdLanding } from '../land-child.mjs';
import { ADOPTED_LIMIT_MS, adoptLandings, landingsRunning, startLanding, stopTree, watch } from '../landing.mjs';
import { DeckRefusal, LANDING_INTERRUPTED, addReply, beginLanding, interruptLandings, listItems, postItem, registerRun, setSlices } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';

const REFUSED = 'NOT landed: origin/feat/x is at 9999999, the gate2 signed 0305827; nothing run';
const reread = (id) => listItems().find((item) => item.id === id);
const deckLines = (id) => reread(id).replies.filter((message) => message.author === 'deck').map((message) => message.text);
/** Every step queued behind a settled promise has run, a settle's turn and the queued start's after it too. */
const turn = async () => { for (let pass = 0; pass < 3; pass += 1) await nextTurn(); };

/** A repository, and the path of a linked worktree of it that is gone. */
function aRepo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-off-main-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  return { repo, worktree: path.join(root, 'wt') };
}

/** The worktree back on disk, as a recreate leaves it. */
function present({ repo, worktree }) {
  fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${repo.replace(/\\/g, '/')}/.git/worktrees/feat-x\n`);
}

/** A signed gate2 in `repo` whose ticket's run record names `worktree`. */
function aGate2({ repo, worktree }) {
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ...withTicket({ pr: '#250', sha: '0305827' }, repo, 'yellow') });
  setSlices(registerRun({ repo, pid: 4242 }).id, [], undefined, { slug: `x-${gate.ticket.slice(4)}`, ticket: gate.ticket, worktree });
  addReply(gate.id, SIGN_OFF);
  return gate;
}

/** `startLanding`'s seams: each recreate stays out until the test settles it, each child until the test closes it. */
function seams() {
  const children = [];
  const recreates = [];
  const spawn = () => {
    const child = Object.assign(new EventEmitter(), { pid: 9000 + children.length, stdout: null, stderr: null });
    children.push(child);
    return child;
  };
  const recreate = (gate, slug, worktree) => new Promise((resolve, reject) => recreates.push({ gate: gate.id, slug, worktree, resolve, reject }));
  return { children, recreates, deps: { spawn, recreate, env: {} } };
}

test('a second Sign off queues behind a recreate', async (t) => {
  tempDeck(t);
  const at = aRepo(t);
  const { children, recreates, deps } = seams();
  const first = aGate2(at);
  startLanding(first.id, deps);
  assert.deepEqual(recreates.map(({ gate, slug, worktree }) => ({ gate, slug, worktree })), [{ gate: first.id, slug: `x-${first.ticket.slice(4)}`, worktree: at.worktree }]);
  assert.equal(reread(first.id).landing.state, 'running', 'stored before the recreate is waited on');

  const second = aGate2(at);
  startLanding(second.id, deps);
  assert.deepEqual(deckLines(second.id), [`landing queued behind ${first.id}`]);
  assert.equal(recreates.length, 1, 'a queued press recreates nothing');
  assert.equal(children.length, 0);

  present(at);
  recreates[0].resolve();
  await turn();
  assert.equal(children.length, 1, 'the first alone');
  assert.equal(reread(second.id).landing.state, 'queued');

  children[0].emit('close', 1, null);
  assert.match(deckLines(first.id).at(-1), /^recreated .+ at 0305827; NOT landed: /);
  await turn();
  assert.equal(children.length, 2, 'the settle starts the second');
  assert.equal(reread(second.id).landing.state, 'running');
  children[1].emit('close', 1, null);
});

// deck-never-blocks S17 (B1): together they held every page for over a second.
test('two refused recreates and the queued start each take a pass of the loop of their own', async (t) => {
  tempDeck(t);
  const [at, other] = [aRepo(t), aRepo(t)];
  const { children, recreates, deps } = seams();
  const ids = [at, at, other].map((where) => {
    const { id } = aGate2(where);
    startLanding(id, deps);
    return id;
  });
  const states = () => ids.map((id) => reread(id).landing.state).join(' ');
  present(at);
  for (const { reject } of recreates) reject(new DeckRefusal(REFUSED));

  const seen = [states()];
  for (let pass = 0; pass < 6; pass += 1) {
    await nextTurn();
    if (states() !== seen.at(-1)) seen.push(states());
  }

  assert.deepEqual(seen, ['running queued running', 'refused queued running', 'refused queued refused', 'refused running refused']);
  children[0].emit('close', 1, null);
});

test('a refused recreate frees the queue', async (t) => {
  tempDeck(t);
  const at = aRepo(t);
  const { children, recreates, deps } = seams();
  const announced = [];
  const first = aGate2(at);
  startLanding(first.id, { ...deps, announce: (what) => announced.push(what) });
  const second = aGate2(at);
  startLanding(second.id, deps);

  present(at);
  recreates[0].reject(new DeckRefusal(REFUSED));
  await turn();
  assert.equal(deckLines(first.id).at(-1), REFUSED);
  assert.equal(reread(first.id).landing.state, 'refused');
  assert.deepEqual(announced, ['landing-settled', 'landing-queued'], 'the pages repaint after each, since no request is left to answer');
  assert.equal(reread(second.id).landing.state, 'running');
  assert.equal(children.length, 1, 'the second alone was spawned');
  children[0].emit('close', 1, null);
});

test('a recreate that breaks says so and frees the queue', async (t) => {
  tempDeck(t);
  const at = aRepo(t);
  const { children, recreates, deps } = seams();
  const gate = aGate2(at);
  startLanding(gate.id, deps);
  recreates[0].reject(new Error('the worker running recreate stopped with no answer (exit code 1)'));
  await turn();
  assert.equal(deckLines(gate.id).at(-1), `NOT landed: the worktree ${at.worktree} is gone and could not be recreated (the worker running recreate stopped with no answer (exit code 1)); nothing run`);
  assert.equal(children.length, 0);
});

test('a landing settled meanwhile is not started', async (t) => {
  tempDeck(t);
  const at = aRepo(t);
  const { children, recreates, deps } = seams();
  const gates = [aGate2(at), aGate2(aRepo(t))];
  for (const gate of gates) startLanding(gate.id, deps);
  interruptLandings(() => false);

  recreates[0].resolve();
  recreates[1].reject(new DeckRefusal(REFUSED));
  await turn();
  assert.equal(children.length, 0);
  for (const gate of gates) assert.equal(deckLines(gate.id).at(-1), LANDING_INTERRUPTED, 'nothing is written over what settled it');
  assert.equal(landingsRunning(), 0);
});

test('a landing begun again meanwhile is left to its own recreate', async (t) => {
  tempDeck(t);
  const at = aRepo(t);
  const { children, recreates, deps } = seams();
  const gate = aGate2(at);
  startLanding(gate.id, deps);
  interruptLandings(() => false);
  await new Promise((resolve) => setTimeout(resolve, 5)); // a landing is told from the last by when it started
  startLanding(gate.id, deps);

  present(at);
  recreates[0].reject(new DeckRefusal(REFUSED));
  await turn();
  assert.equal(reread(gate.id).landing.state, 'running', "the first recreate's refusal is not the second landing's");
  recreates[1].resolve();
  await turn();
  assert.equal(children.length, 1);
  children[0].emit('close', 1, null);
});

test('a recreate counts as a landing', async (t) => {
  tempDeck(t);
  const { children, recreates, deps } = seams();
  const [refused, landed] = [aRepo(t), aRepo(t)];
  startLanding(aGate2(refused).id, deps);
  assert.equal(landingsRunning(), 1, 'while the recreate is out');
  recreates[0].reject(new DeckRefusal(REFUSED));
  await turn();
  assert.equal(landingsRunning(), 0, 'after a refusal');

  startLanding(aGate2(landed).id, deps);
  recreates[1].resolve();
  await turn();
  assert.equal(landingsRunning(), 1, 'counted once while land runs');
  children[0].emit('close', 1, null);
  await turn();
  assert.equal(landingsRunning(), 0);
});

test('a restart mid-recreate reads interrupted', async (t) => {
  tempDeck(t);
  const { recreates, deps } = seams();
  const gate = aGate2(aRepo(t));
  startLanding(gate.id, deps);
  assert.equal(reread(gate.id).landing.pid, undefined);

  await adoptLandings({ table: () => assert.fail('a landing with no pid needs no process list') });
  assert.equal(deckLines(gate.id).at(-1), LANDING_INTERRUPTED);
  recreates[0].resolve();
  await turn();
});

/** A watched child whose stop is out until the test settles it; `fire` is its time limit. */
function aWatched() {
  const child = Object.assign(new EventEmitter(), { pid: 9001, stdout: null, stderr: null });
  const held = { child, outcomes: [] };
  const clock = { setTimeout: (fire) => void (held.fire = fire), clearTimeout: () => {} };
  const kill = () => new Promise((resolve, reject) => Object.assign(held, { stopped: resolve, failed: reject }));
  watch(child, { clock, kill, timeoutMs: 1, done: (outcome) => held.outcomes.push(outcome), dir: os.tmpdir() });
  return held;
}

test('a timed-out child reads timed out', async () => {
  const held = aWatched();
  held.fire();
  held.child.emit('close', null, 'SIGKILL');
  await turn();
  assert.deepEqual(held.outcomes, [], 'a close during the stop settles nothing');
  assert.equal(landingsRunning(), 1, 'counted until the stop ends');

  held.stopped();
  await turn();
  assert.deepEqual(held.outcomes, [{ timedOut: true }]);
  assert.equal(landingsRunning(), 0);
});

test('a stop that fails still settles', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const held = aWatched();
  held.fire();
  held.failed(new Error('Access is denied'));
  await turn();
  held.child.emit('close', null, 'SIGKILL');
  assert.deepEqual(held.outcomes, [{ timedOut: true }]);
  assert.deepEqual(logged.mock.calls.map(({ arguments: said }) => said), [['[deck] a landing step failed:', 'Access is denied']]);
});

test('an adopted land that exits while it is stopped reads timed out', async (t) => {
  tempDeck(t);
  const at = aRepo(t);
  const gate = aGate2(at);
  const child = spawnChild(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  t.after(() => child.kill());
  beginLanding(gate.id, { worktree: at.worktree });
  holdLanding(gate.id, child.pid);
  const exited = new Promise((resolve) => child.on('exit', resolve));
  const table = () => [{ pid: child.pid, name: 'node.exe', command: 'node C:/pilot/bin/pilot.mjs land', ageS: 0 }];

  // The poll is live until it is cleared, as a real interval is.
  const held = {};
  const clock = {
    setInterval: (poll) => void (held.poll = poll), clearInterval: () => (held.poll = () => {}),
    setTimeout: (fire) => void (held.fire = fire), clearTimeout: () => {},
  };
  const stop = async () => {
    child.kill();
    await exited;
    held.poll();
  };
  const adopted = adoptLandings({ table, clock, stop, env: {} });
  held.fire();
  await adopted;
  assert.equal(deckLines(gate.id).at(-1), `NOT landed: timed out after ${ADOPTED_LIMIT_MS / 60_000} min; the deck stopped land ${child.pid}`);
});

test('stopTree ends a real child', async (t) => {
  // Its own group off Windows, as a land child leads one.
  const child = spawnChild(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform !== 'win32', windowsHide: true });
  t.after(() => child.kill());
  const exited = new Promise((resolve) => child.on('exit', resolve));
  await stopTree(child.pid);
  await exited;
  await assert.rejects(stopTree(1), /not a pid/);
});
