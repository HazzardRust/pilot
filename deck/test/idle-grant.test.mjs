/**
 * idle-nag-grant S1, spec 1, 2; L3, L4.
 *
 * A `deck_ticket co-pilot` grant counts as the crew being seen in its repository, so the idle wake and the lane's idle
 * refusal come no sooner than 20 min after it, however old the last crew heartbeat; a refused grant moves nothing. The
 * nag stamps `idleNoted` with its own time, and an episode is noted while `idleNoted >= crewSeenAt`, so an old stamp
 * (the crew moment it noted) re-nags nothing. Every test takes its own store; the clock is mocked, never waited on.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { crewSeenAt, forgetAgents, noteAgent } from '../agents.mjs';
import { KIND_GATE1, KIND_TICKET, SIGN_OFF, messagesOf } from '../items.mjs';
import { lanesOf } from '../lanes.mjs';
import { neverGranted } from '../recut.mjs';
import { armIdle } from '../server-wait.mjs';
import { DeckRefusal, addReply, listItems, postItem, resolveItem, setCoPilot } from '../store.mjs';
import { noteIdle } from '../store-tickets.mjs';
import { postStored, shapedTicketBody, takeLive, tempDeck } from '../testUtils.mjs';

const { callTool } = await import('../server.mjs');

const REPO = path.resolve('D:/work/idle-grant');
const MIN = 60_000;
const HOUR = 60 * MIN;
const START = Date.parse('2026-12-01T09:00:00Z');

const stored = (id) => listItems().find((item) => item.id === id);
const idleLines = (id) => messagesOf(stored(id)).filter((line) => line.from === 'deck' && line.text.startsWith('Idle '));
const heartbeat = () => noteAgent({ agentId: 'crew1', agentType: 'pilot:pilot-implementer', cwd: REPO });
const ticketCall = async (id, action) => (await callTool('deck_ticket', { id, action })).content[0].text;
const yellow = (title, extra = {}) => postStored({ kind: KIND_TICKET, title, body: shapedTicketBody(title), repo: REPO, sliceCount: 3, state: 'yellow', ...extra });

/** A ticket signed through its own gate1, as the user signs one: yellow, its plan never granted. */
function signed(title) {
  const ticket = postItem({ kind: KIND_TICKET, title, body: shapedTicketBody(title), repo: REPO });
  takeLive(ticket.id);
  const plan = { artefact: 'docs/design/x/architecture.md', branch: 'feat/x', sha: '0'.repeat(40) };
  const gate = postItem({ kind: KIND_GATE1, title: 'Gate 1', body: 'The design.\nBase: pilot\nExpected size: 100 changed lines in 1 layer', repo: REPO, ...plan, locked: 1, slices: '| S1 |', sliceCount: 1, surface: false, ticket: ticket.id });
  addReply(gate.id, SIGN_OFF);
  resolveItem(gate.id, 'Signed off.');
  return stored(ticket.id);
}

/** Its own store, the clock at START, the roster just started, and the crew's last heartbeat at START. */
function staleCrew(t) {
  tempDeck(t);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: START });
  forgetAgents();
  t.after(forgetAgents);
  heartbeat();
}

/** From a grant just made: nothing at 20 min - 1 ms, neither a line nor the lane's refusal; one more line at 20 min. */
function quietFullTwenty(t, id, before) {
  armIdle(); // what the tool's announce does once the call returns
  t.mock.timers.tick(20 * MIN - 1);
  assert.equal(idleLines(id).length, before, 'no Idle line before 20 min past the grant');
  assert.equal(lanesOf(REPO).refusal, null, 'no idle refusal before 20 min past the grant');
  t.mock.timers.tick(1);
  assert.equal(idleLines(id).length, before + 1, 'one Idle line at 20 min past the grant');
}

test("a ticket's first grant over a stale crew moment waits the full 20 min", async (t) => {
  staleCrew(t);
  const ticket = signed('first grant');
  assert.ok(neverGranted(ticket), 'the planDrift path');
  t.mock.timers.tick(3 * HOUR);

  assert.match(await ticketCall(ticket.id, 'co-pilot'), new RegExp(`^Co-pilot ${ticket.id}: live`));
  assert.equal(crewSeenAt(REPO), START + 3 * HOUR, 'the grant is the crew-seen moment');
  quietFullTwenty(t, ticket.id, 0);
});

test('a later grant over a stale crew moment waits the full 20 min, and so does a re-grant', async (t) => {
  staleCrew(t);
  const ticket = yellow('later grant');
  assert.ok(!neverGranted(ticket), 'the plain path');
  t.mock.timers.tick(3 * HOUR);

  assert.match(await ticketCall(ticket.id, 'co-pilot'), new RegExp(`^Co-pilot ${ticket.id}: live`));
  quietFullTwenty(t, ticket.id, 0);

  assert.match(await ticketCall(ticket.id, 'release'), /released/);
  t.mock.timers.tick(HOUR);
  assert.match(await ticketCall(ticket.id, 'co-pilot'), new RegExp(`^Co-pilot ${ticket.id}: live`));
  quietFullTwenty(t, ticket.id, 1);
});

test('a refused grant leaves the clock alone', async (t) => {
  staleCrew(t);
  const waiting = signed('waiting'); // signed first: an open red ticket in the repository would hold its gate1 back
  const red = postStored({ kind: KIND_TICKET, title: 'red', body: shapedTicketBody('red'), repo: REPO, sliceCount: 3, state: 'red' });
  const holder = yellow('holder');
  setCoPilot(holder.id, true);
  t.mock.timers.tick(3 * HOUR);

  await assert.rejects(async () => ticketCall(red.id, 'co-pilot'), DeckRefusal, 'a red ticket has no co-pilot');
  await assert.rejects(async () => ticketCall(waiting.id, 'co-pilot'), DeckRefusal, 'a held lane refuses a first grant after its drift check');
  assert.equal(crewSeenAt(REPO), START, 'neither refusal moved the crew-seen moment');
});

test('the nag stamps its own time, once per episode', (t) => {
  tempDeck(t);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: START });
  forgetAgents();
  t.after(forgetAgents);
  const ticket = yellow('stamped');
  setCoPilot(ticket.id, true);
  t.mock.timers.tick(25 * MIN);

  noteIdle(ticket.id, crewSeenAt(REPO));
  const [line] = idleLines(ticket.id);
  assert.equal(stored(ticket.id).idleNoted, Date.parse(line.repliedAt), "the stamp is the nag's own time");
  assert.equal(stored(ticket.id).idleNoted, START + 25 * MIN);
  assert.throws(() => noteIdle(ticket.id, crewSeenAt(REPO)), DeckRefusal, 'one nag per crew moment');

  armIdle();
  t.mock.timers.tick(60 * MIN);
  assert.equal(idleLines(ticket.id).length, 1, 'a quiet hour adds no line');
  heartbeat();
  t.mock.timers.tick(20 * MIN - 1);
  assert.equal(idleLines(ticket.id).length, 1);
  t.mock.timers.tick(1);
  assert.equal(idleLines(ticket.id).length, 2, 'a heartbeat then 20 quiet min is a new episode');
});

test('an old crew-moment stamp does not re-nag', (t) => {
  tempDeck(t);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: START });
  forgetAgents();
  t.after(forgetAgents);
  // A stamp from before the nag stamped its own time: the crew moment it noted, which is the roster's start here.
  const ticket = yellow('noted before', { idleNoted: crewSeenAt(REPO) });
  setCoPilot(ticket.id, true);

  armIdle();
  t.mock.timers.tick(60 * MIN);
  assert.equal(idleLines(ticket.id).length, 0);
});
