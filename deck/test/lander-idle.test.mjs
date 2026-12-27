/**
 * standing-lander S4 (spec 3, 10; L3, A2, A4): the lander ends 55 min after its last move, a hung one is killed at 60,
 * and a daemon restart adopts the recorded lander rather than starting a second. Every spawn and kill is a stub, every
 * clock injected, no sleeps; every test takes its own store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { registerSession, waitForReply } from '../client.mjs';
import { closeLanded } from '../closing-report.mjs';
import { KIND_GATE2, KIND_REPORT, SIGN_OFF, isOpen } from '../items.mjs';
import { postSteps } from '../store-steps.mjs';
import { ensureLander, landerWaitEnd, noteLanderMove, reconcileLanders } from '../lander.mjs';
import { landerDue } from '../landing-replies.mjs';
import { successorOwedOf } from '../crew-handoff.mjs';
import { callTool, runTool } from '../server-tools.mjs';
import { announceChange } from '../server-wait.mjs';
import { readLander, writeLander } from '../store-landers.mjs';
import { repliesSince } from '../store-runs.mjs';
import { storeText } from '../store-text.mjs';
import { addReply, beginLanding, listItems, postItem, settleLanding } from '../store.mjs';
import { deckOnAPort, tempDeck, withTicket } from '../testUtils.mjs';

function aRepo(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-idle-repo-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, '.git'));
  return repo;
}

/** A gate2 the user has signed, in `repo`. */
function aSigned(repo) {
  const evidence = withTicket({ pr: '#590', sha: '0305827' }, repo, 'yellow');
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, author: 'qa', ...evidence });
  addReply(gate.id, SIGN_OFF);
  return gate;
}

/** A spawn that must never be called: a test that reaches it fails on the throw. */
const noSpawn = () => { throw new Error('nothing spawns'); };

const CLAUDE = path.resolve(os.tmpdir(), 'no-such-claude', process.platform === 'win32' ? 'claude.exe' : 'claude');
const MIN = 60_000;
const T0 = Date.parse('2026-12-14T10:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();

/** A stub spawn whose children are recorded and never run; their pids count as live for `alive`. */
function aSpawn(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-idle-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const calls = [];
  let next = 50_000;
  const spawn = () => {
    const child = new EventEmitter();
    child.pid = (next += 1);
    child.stdin = { on() {}, end() {} };
    calls.push(child);
    return child;
  };
  return { calls, deps: { spawn, env: { PATH: '' }, claude: CLAUDE, home } };
}

/** A process table holding `pid`, started at `startedMs`, as read at `nowMs`. */
const tableWith = (pid, startedMs, nowMs) => () => [{ pid, name: 'claude.exe', command: 'claude', ageS: (nowMs - startedMs) / 1000 }];

test('the idle clock ends at 55 min after the last move, and a wait leaves it unchanged', () => {
  const record = { lastMoveAt: iso(T0) };
  assert.ok(landerWaitEnd(record, T0 + 54 * MIN + 59_000) > 0, 'still on at 54:59');
  assert.equal(landerWaitEnd(record, T0 + 54 * MIN + 59_000), 1000, 'one second left');
  assert.equal(landerWaitEnd(record, T0 + 55 * MIN), 0, 'ends at 55:00');
  assert.equal(landerWaitEnd(record, T0 + 90 * MIN), 0, 'past it is still the end, never negative');
});

test('a move restarts the clock; a lander with no record is not stamped', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  writeLander(repo, { pid: 4242, startedAt: iso(T0), lastMoveAt: iso(T0), moveless: 0 });

  noteLanderMove(repo, T0 + 40 * MIN);
  assert.equal(landerWaitEnd(readLander(repo), T0 + 55 * MIN), 40 * MIN, 'the Land again at 40 moves the end to 95');
  assert.equal(landerWaitEnd(readLander(repo), T0 + 95 * MIN), 0);
  noteLanderMove(repo, T0 + 10 * MIN);
  assert.equal(readLander(repo).lastMoveAt, iso(T0 + 40 * MIN), 'an older stamp never moves the clock back');

  const other = aRepo(t);
  noteLanderMove(other, T0);
  assert.equal(readLander(other), null, 'no record, nothing written');

  // Through the deck's own write path: the lander's Resolving on a gate2 is a move, its read is not (A2).
  const gate = aSigned(repo);
  callTool('deck_read', { author: 'pilot:pilot-lander', repo });
  assert.equal(readLander(repo).lastMoveAt, iso(T0 + 40 * MIN), 'a read moves nothing');
  const before = Date.now();
  callTool('deck_reply', { id: gate.id, text: 'Resolving', author: 'pilot:pilot-lander', repo }, { spawn: noSpawn, env: {} });
  assert.ok(Date.parse(readLander(repo).lastMoveAt) >= before, "the lander's Resolving stamped the clock");
});

test('a hung lander is killed at 60 min after its last move, by its recorded pid, not before', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  aSigned(repo);
  writeLander(repo, { pid: 4242, startedAt: iso(T0), lastMoveAt: iso(T0), moveless: 0 });
  const killed = [];
  const at = (nowMs) => ({ now: () => nowMs, alive: (pid) => pid === 4242, table: tableWith(4242, T0, nowMs), kill: (pid) => killed.push(pid), spawn: noSpawn });

  reconcileLanders(at(T0 + 59 * MIN + 59_000));
  assert.deepEqual(killed, [], 'not at 59:59');
  reconcileLanders(at(T0 + 60 * MIN));
  assert.deepEqual(killed, [4242], 'killed at 60:00, by pid');
});

test('a restart adopts the recorded lander and never doubles; a dead or reused pid gets one fresh lander', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  aSigned(repo);
  const { calls, deps } = aSpawn(t);
  const now = T0 + 5 * MIN;
  writeLander(repo, { pid: 4242, startedAt: iso(T0), lastMoveAt: iso(T0), moveless: 0 });
  const live = { ...deps, now: () => now, alive: (pid) => pid === 4242, table: tableWith(4242, T0, now), kill: () => assert.fail('nothing is killed') };

  reconcileLanders(live);
  reconcileLanders(live);
  assert.equal(calls.length, 0, 'a live recorded pid is adopted: 0 spawns');
  reconcileLanders({ ...live, now: () => T0 + 61 * MIN, table: () => { throw new Error('no table'); } });
  assert.equal(calls.length, 0, 'a table that cannot be read: no spawn, and no kill though past 60');

  reconcileLanders({ ...live, table: tableWith(4242, T0 + 3 * MIN, now) });
  assert.equal(calls.length, 1, 'a pid another process now holds (started 3 min after the record) is not ours: 1 spawn');
  reconcileLanders({ ...live, alive: (pid) => pid === calls[0].pid, table: tableWith(calls[0].pid, now, now) });
  assert.equal(calls.length, 1, 'the fresh one is live: still 1');

  writeLander(repo, { pid: 4243, startedAt: iso(T0), lastMoveAt: iso(T0), moveless: 0 });
  reconcileLanders({ ...live, alive: () => false });
  assert.equal(calls.length, 2, 'a dead recorded pid with a gate2 due: 1 more spawn');
});

const asLander = (repo, since, timeout) => runTool('deck_wait', { author: 'pilot:pilot-lander', repo, since, timeout }, new AbortController().signal)
  .then((result) => JSON.parse(result.content[0].text));

test("the lander's wait wakes on a press in its repo with the new due id, and says end: idle at the clock", async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const first = aSigned(repo);
  const lastMoveAt = iso(Date.now() - MIN);
  writeLander(repo, { pid: 4242, startedAt: lastMoveAt, lastMoveAt, moveless: 0 });
  const since = repliesSince(0, Infinity).seq;

  const quiet = await asLander(repo, since, 20);
  assert.deepEqual(quiet, { due: [first.id], settled: [], replied: [], seq: since }, 'nothing happened: no end, the seq unmoved');

  const parked = asLander(repo, since, 1000);
  const second = aSigned(repo);
  announceChange('test');
  const woke = await parked;
  assert.deepEqual(woke.due, [first.id, second.id], 'the press is on the page');
  assert.ok(woke.seq > since, 'past the seq it was sent');
  assert.equal(woke.end, undefined);
  assert.equal(readLander(repo).lastMoveAt, lastMoveAt, 'a wait is no move');

  const idle = iso(Date.now() - 55 * MIN);
  writeLander(repo, { pid: 4242, startedAt: idle, lastMoveAt: idle, moveless: 0 });
  assert.equal((await asLander(repo, woke.seq, 1000)).end, 'idle', 'at 55:00 the wait ends');

  // A deck landing event is a move (A2): on the page once, and it restarts the clock.
  beginLanding(first.id, { worktree: `${repo}-land-x` });
  settleLanding(first.id, { ok: false, line: 'NOT landed: npm test failed' });
  const told = await asLander(repo, woke.seq, 1000);
  assert.deepEqual(told.settled, [{ id: first.id, line: 'NOT landed: npm test failed' }], 'the settle is on the page');
  assert.equal(told.end, undefined, 'the settle moved the end past now');
  assert.deepEqual((await asLander(repo, woke.seq, 20)).settled, [], 'told once: the settle was stamped a move');
});

test('QA-F1: a landing that settles while the lander is mid-move is still told to its next wait, once', async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  aSigned(repo);
  const second = aSigned(repo);
  const started = iso(Date.now() - 2 * MIN);
  writeLander(repo, { pid: 4242, startedAt: started, lastMoveAt: started, moveless: 0 });
  const since = repliesSince(0, Infinity).seq;
  // The second refuses while the lander posts the first's report, whose move stamps a moment after that settle.
  beginLanding(second.id, { worktree: `${repo}-land-y` });
  settleLanding(second.id, { ok: false, line: 'NOT landed: feat/y conflicts with pilot in list.txt' });
  noteLanderMove(repo, Date.parse(listItems().find((item) => item.id === second.id).landing.at) + 50);

  const told = await asLander(repo, since, 20);
  assert.deepEqual(told.settled, [{ id: second.id, line: 'NOT landed: feat/y conflicts with pilot in list.txt' }], 'the masked settle is on the page');
  assert.deepEqual((await asLander(repo, since, 20)).settled, [], 'told once');
});

test('QA-F2: an idle end restarts nothing until a press, a settle or a reply; it never counts toward the crash cap', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aSigned(repo);
  const { calls, deps } = aSpawn(t);
  // The clock runs 55 min behind, so the idle end lands just after the press, and the reply below after that.
  let clock = Date.now() + 2 - 55 * MIN;
  const at = { ...deps, now: () => new Date(clock), alive: () => false, table: () => [] };
  writeLander(repo, { pid: 4100, startedAt: iso(clock - MIN), lastMoveAt: iso(clock - MIN), moveless: 2 });

  assert.equal(ensureLander(repo, at).started, true);
  clock += 55 * MIN; // its wait said end: idle, and it ended its turn
  calls[0].emit('exit');
  assert.equal(calls.length, 1, 'the idle exit restarts nothing');
  assert.equal(readLander(repo).moveless, 2, 'an idle exit is no crash');
  assert.ok(readLander(repo).idleAt, 'the record says it ended idle');
  assert.equal(listItems().find((item) => item.id === gate.id).replies.some((r) => /exited 3 times/.test(r.text)), false);
  reconcileLanders({ ...at, now: () => clock + MIN });
  assert.equal(calls.length, 1, 'nor does the tick, with nothing new');
  assert.equal(ensureLander(repo, at).started, false, 'nor a bare call');

  // The user's answer on the page: the route runs ensureLander after storing it.
  for (const past = Date.parse(readLander(repo).idleAt) + 2; Date.now() < past;);
  addReply(gate.id, 'Keep timeout 30.');
  assert.equal(ensureLander(repo, at).started, true, "the user's reply on the due gate2 starts a lander");
  assert.equal(calls.length, 2);
  assert.equal(readLander(repo).idleAt, undefined, 'the fresh record is live, not idle');
});

test('a reply between the idle end and the exit is news: the exit starts the next lander', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aSigned(repo);
  const { calls, deps } = aSpawn(t);
  // Started so its idle end fell 20 ms ago; the user answers now, and the lander exits a minute later.
  let clock = Date.now() - 55 * MIN - 20;
  const at = { ...deps, now: () => new Date(clock), alive: () => false, table: () => [] };
  assert.equal(ensureLander(repo, at).started, true);
  addReply(gate.id, 'Keep timeout 30.');
  clock = Date.now() + MIN;
  calls[0].emit('exit');
  assert.equal(calls.length, 2, 'the reply after the idle end, before the exit, started the next lander');
  assert.equal(readLander(repo).idleAt, undefined, 'its record is live');
});

test('an idle-ended record whose pid another process holds blocks no start, even on a table that cannot be read', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aSigned(repo);
  const { calls, deps } = aSpawn(t);
  const idleAt = iso(Date.now() - 1000);
  writeLander(repo, { pid: 4100, startedAt: iso(Date.now() - 60 * MIN), lastMoveAt: iso(Date.now() - 56 * MIN), moveless: 0, idleAt });
  addReply(gate.id, 'Keep timeout 30.');
  const at = { ...deps, alive: () => true, table: () => { throw new Error('no table'); } };
  assert.equal(ensureLander(repo, at).started, true, 'the reused pid is no lander: an idle end left none');
  assert.equal(calls.length, 1);
});

test('a message with no stamp is no news to an idle-ended lander', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aSigned(repo);
  const { calls, deps } = aSpawn(t);
  writeLander(repo, { pid: 4100, startedAt: iso(Date.now() - 60 * MIN), lastMoveAt: iso(Date.now() - 56 * MIN), moveless: 0, idleAt: iso(Date.now() + MIN) });
  const doc = JSON.parse(storeText(process.env.PILOT_DECK_DIR));
  const item = doc.items.find((one) => one.id === gate.id);
  item.replies.push({ from: 'user', text: 'unstamped' });
  fs.writeFileSync(path.join(process.env.PILOT_DECK_DIR, 'deck.json'), JSON.stringify(doc));
  assert.equal(ensureLander(repo, { ...deps, alive: () => false, table: () => [] }).started, false, '"undefined" sorts after every stamp, but is none');
  assert.equal(calls.length, 0);
});

test("fund-F1: a lander's crew-handoff, posted as its advice says, owes no co-pilot and closes once a fresh lander is briefed with it", (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aSigned(repo);
  const { calls, deps } = aSpawn(t);
  const briefs = [];
  const spawn = (...args) => { const child = deps.spawn(...args); child.stdin = { on() {}, end(text) { briefs.push(text); } }; return child; };
  const at = { ...deps, spawn, alive: () => false, table: () => [] };
  const posted = callTool('deck_post', {
    kind: 'crew-handoff', author: 'pilot:pilot-lander', repo, title: 'Lander hand-off',
    body: `Gate2: ${gate.id}\nCommitted: nothing\nNext: pilot landing ${gate.id}`,
  }, at);
  const id = /itm_[0-9a-f]{12}/.exec(posted.content[0].text)[0];
  announceChange('test');
  const handoff = () => listItems().find((item) => item.id === id);
  assert.equal(isOpen(handoff()), true, 'the settle leaves it open');
  assert.equal(successorOwedOf(listItems(), repo, null).length, 0, 'no co-pilot successor is owed for it');

  assert.equal(ensureLander(repo, at).started, true);
  assert.equal(calls.length, 1);
  assert.match(briefs[0], new RegExp(`Pick up your crew hand-off first: ${id}\\.`));
  assert.equal(isOpen(handoff()), false, 'the start that briefed it closed it');
});

test("QA-F2: the pilot's answer under the lander's `Needs attention:` wakes an idle-ended lander", (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aSigned(repo);
  const { calls, deps } = aSpawn(t);
  const at = { ...deps, alive: () => false, table: () => [] };
  callTool('deck_reply', { id: gate.id, text: 'Needs attention: config.txt:2, 90 or 30; default 30, because it is the feature', author: 'pilot:pilot-lander' }, at);
  const idleAt = iso(Date.now());
  writeLander(repo, { pid: 4100, startedAt: iso(Date.now() - 60 * MIN), lastMoveAt: iso(Date.now() - 56 * MIN), moveless: 0, idleAt });
  assert.equal(ensureLander(repo, at).started, false, 'nothing new since the idle end');

  for (const past = Date.parse(idleAt) + 2; Date.now() < past;);
  callTool('deck_reply', { id: gate.id, text: 'The user says: keep timeout 30.', author: 'pilot:pilot' }, at);
  assert.equal(calls.length, 1, "the pilot's reply on the gate2 started one lander");
});

test('a landed gate2 whose ticket holds its closing report is not due, and starts no lander', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aSigned(repo);
  beginLanding(gate.id, { worktree: `${repo}-land-x` });
  settleLanding(gate.id, { ok: true, sha: 'abc1234def', line: 'landed abc1234' });
  closeLanded(gate.id);
  assert.deepEqual(landerDue(listItems(), repo), [gate.id], 'landed, ticket open, no report: the tail is still owed');

  // The tail's own order (closing-report.mjs): the steps thread, then the report, which leaves the ticket open under it.
  postSteps({ ticket: gate.ticket, repo, title: 'Human steps: x', steps: [{ text: 'Rotate the key.' }] });
  postItem({ kind: KIND_REPORT, title: 'Report', body: 'Closed.', repo, author: 'pilot:pilot-lander', ticket: gate.ticket });
  assert.equal(listItems().some((item) => item.id === gate.ticket && isOpen(item)), true, 'the ticket is still open');
  assert.deepEqual(landerDue(listItems(), repo), [], 'the report is the tail: nothing is due though the ticket is open');
  assert.equal(ensureLander(repo, { spawn: noSpawn, env: {} }).started, false, '0 spawns');
});

/** A deck of this test's own on a port, the stdio client pointed at it. */
async function aDeckOnAPort(t) {
  const base = await deckOnAPort(t);
  const before = process.env.PILOT_DECK_PORT;
  process.env.PILOT_DECK_PORT = new URL(base).port;
  t.after(() => {
    if (before === undefined) delete process.env.PILOT_DECK_PORT;
    else process.env.PILOT_DECK_PORT = before;
  });
}

const clientWait = async (repo, timeout, onPoll) => {
  let polls = 0;
  const started = Date.now();
  const result = await waitForReply({ author: 'pilot:pilot-lander', repo, timeout }, 50, (count) => { polls += 1; onPoll?.(count); });
  return { page: JSON.parse(result.content[0].text), polls, tookMs: Date.now() - started };
};

test("the client hands the lander its page at once on end: idle or a seq past the one sent, and keeps waiting on neither", async (t) => {
  await aDeckOnAPort(t);
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd)); // first, so the repository is left before it is removed
  const here = aRepo(t);
  const first = aSigned(here);
  // On the deck after the press that started it, in its repository, as a lander is: its cursor is past that press.
  process.chdir(here);
  const { repo } = await registerSession();
  const fresh = iso(Date.now() - MIN);
  writeLander(repo, { pid: 4242, startedAt: fresh, lastMoveAt: fresh, moveless: 0 });

  const quiet = await clientWait(repo, 300);
  assert.ok(quiet.tookMs >= 280, `neither end nor a new seq: it waited to its deadline (${quiet.tookMs} ms, ${JSON.stringify(quiet.page)})`);
  assert.deepEqual(quiet.page.due, [first.id]);

  // Pressed only once two empty polls have been counted, between polls, so the next one must bring it back:
  // no clock decides either, and the wait is far longer than any poll.
  const pressed = await clientWait(repo, 20_000, (count) => { if (count === 2) { aSigned(repo); announceChange('test'); } });
  assert.equal(pressed.page.due.length, 2, 'the press came back');
  assert.equal(pressed.polls, 2, 'it kept polling on neither, and the first poll after the press returned it');
  assert.ok(pressed.tookMs < 15_000, `at once, not at the deadline (${pressed.tookMs} ms)`);

  const idle = iso(Date.now() - 55 * MIN);
  writeLander(repo, { pid: 4242, startedAt: idle, lastMoveAt: idle, moveless: 0 });
  const ended = await clientWait(repo, 20_000);
  assert.equal(ended.page.end, 'idle');
  assert.ok(ended.tookMs < 15_000 && ended.polls === 0, `end: idle at once (${ended.tookMs} ms, ${ended.polls} polls)`);
});
