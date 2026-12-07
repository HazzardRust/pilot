/**
 * stuck-stash S3 (spec 1, 3; L1, A4): a live red or green ticket whose blocking question or walkthrough has waited
 * `YIELD_MS` on the user leaves its lane in one write, the item left open, and the last answer puts it back at the head
 * of its own stage. Every store test takes its own temp store; nothing touches 4321.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { KIND_GATE2, KIND_QUESTION, KIND_TICKET, KIND_WALKTHROUGH, SIGN_OFF, isLanding, isOpen, messagesOf, nextTicketOf, ticketQueueOf } from '../items.mjs';
import { YIELD_MS } from '../lanes.mjs';
import { fireStash, resumeIn, stashTicket, stashesDue } from '../stash.mjs';
import { addReply, listItems } from '../store.mjs';
import { postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const REPO = 'D:/work/alpha';
const MINUTE = 60_000;
const ago = (minutes) => new Date(Date.now() - minutes * MINUTE).toISOString();
const stored = (id) => listItems().find((item) => item.id === id);
const ticket = (title, state, extra = {}) =>
  postStored({ kind: KIND_TICKET, title, body: shapedTicketBody(title), repo: REPO, sliceCount: 3, state, ...extra });
const ask = (on, postedAt, extra = {}) =>
  postStored({ kind: KIND_QUESTION, title: 'Which schema?', body: 'A or B', repo: REPO, ticket: on.id, blocking: true, options: ['A', 'B'], postedAt, ...extra });

/** A red queue `next` then `stuck`, `stuck` live and asked a blocking question `minutes` ago. */
function stuckRed(t, minutes) {
  tempDeck(t);
  const next = ticket('next', 'red');
  const stuck = ticket('stuck', 'red', { live: true });
  return { next, stuck, question: ask(stuck, ago(minutes)) };
}

test('a stuck red ticket stashes', (t) => {
  const { next, stuck, question } = stuckRed(t, 21);

  const due = stashesDue(listItems(), {}, Date.now());
  assert.deepEqual(due.get(question.id), { key: stuck.id, at: Date.parse(question.postedAt) + YIELD_MS, kind: 'stash' });

  stashTicket(stuck.id, question.id);
  const after = stored(stuck.id);
  assert.deepEqual([after.state, after.live, after.paused?.question, after.paused?.resume], ['red', undefined, question.id, 'red']);
  const asked = stored(question.id);
  assert.equal(isOpen(asked), true, 'the question stays open');
  assert.equal(asked.resolution, undefined, 'no resolution on the stuck item');
  assert.deepEqual(messagesOf(asked).map((line) => line.from), ['deck'], 'one deck line');
  assert.match(messagesOf(asked)[0].text, new RegExp(`^Stashed ${stuck.id}: `), 'the line the pilot reads');
  assert.equal(nextTicketOf(listItems(), REPO, 'red')?.id, next.id, 'the lane takes the next red ticket');
  assert.equal(stashesDue(listItems(), {}, Date.now()).size, 0, 'a stashed ticket is never stashed again');
});

test("the yield timer's fire stashes a red ticket", (t) => {
  const { stuck, question } = stuckRed(t, 21);
  const [[id, { key }]] = stashesDue(listItems(), {}, Date.now());
  fireStash(id, key);
  assert.deepEqual([stored(stuck.id).live, stored(stuck.id).paused?.question], [undefined, question.id]);
});

test('a red ticket 19 minutes in is not stashed', (t) => {
  const { stuck, question } = stuckRed(t, 19);
  assert.equal(stashesDue(listItems(), {}, Date.now()).size, 0);
  assert.throws(() => stashTicket(stuck.id, question.id), /no stash of/);
  assert.equal(stored(stuck.id).live, true);
});

test('a defaultable item never stashes its ticket', (t) => {
  tempDeck(t);
  const stuck = ticket('stuck', 'red', { live: true });
  ask(stuck, ago(21), { title: 'Blocked: npx jscpd', options: ['I ran it', 'Skip it'], recommended: 'Skip it' });
  assert.equal(stashesDue(listItems(), {}, Date.now()).size, 0);
});

test('a stuck green ticket stashes', () => {
  const posted = '2026-12-08T09:00:00.000Z';
  const now = Date.parse(posted) + 21 * MINUTE;
  const green = (id, extra = {}) => ({ id, kind: KIND_TICKET, repo: REPO, state: 'green', live: true, replies: [], ...extra });
  const walk = (id, on) => ({ id, kind: KIND_WALKTHROUGH, repo: REPO, ticket: on, blocking: true, postedAt: posted, replies: [] });
  const concluding = green('itm_green');
  const landing = green('itm_landing', { repo: 'D:/work/beta' });
  const paused = green('itm_paused', { live: undefined, paused: { question: 'itm_w3', at: posted } });
  const gate2 = { id: 'itm_g2', kind: KIND_GATE2, repo: 'D:/work/beta', ticket: landing.id, options: [SIGN_OFF], replies: [{ from: 'user', text: SIGN_OFF }] };
  const items = [concluding, landing, paused, gate2, walk('itm_w1', concluding.id), { ...walk('itm_w2', landing.id), repo: 'D:/work/beta' }, walk('itm_w3', paused.id)];
  assert.equal(isLanding(landing, items), true, 'the fixture lands');

  assert.deepEqual(stashesDue(items, {}, now), new Map([['itm_w1', { key: concluding.id, at: Date.parse(posted) + YIELD_MS, kind: 'stash' }]]));
});

test('a stashed red ticket resumes red', (t) => {
  const { next, stuck, question } = stuckRed(t, 21);
  stashTicket(stuck.id, question.id);

  addReply(question.id, 'A');

  const after = stored(stuck.id);
  assert.equal(after.state, 'red');
  assert.equal(after.paused, undefined);
  assert.deepEqual(ticketQueueOf(listItems(), REPO, 'red').map((item) => item.id), [stuck.id, next.id], 'first in the red queue');
  assert.match(messagesOf(after).at(-1).text, new RegExp(`^Resumed ${stuck.id}: .* head of red$`));
});

test('a stashed green ticket resumes green', (t) => {
  tempDeck(t);
  const next = ticket('next', 'green');
  const stuck = ticket('stuck', 'green', { live: true });
  const question = ask(stuck, ago(21));
  stashTicket(stuck.id, question.id);
  assert.deepEqual([stored(stuck.id).live, stored(stuck.id).paused?.resume], [undefined, 'green']);

  addReply(question.id, 'B');

  assert.deepEqual([stored(stuck.id).state, stored(stuck.id).paused], ['green', undefined]);
  assert.deepEqual(ticketQueueOf(listItems(), REPO, 'green').map((item) => item.id), [stuck.id, next.id]);
});

test('a resume reads the stage the ticket stands in', () => {
  const deckOf = (state, resume) => {
    const queued = { id: 'itm_y', kind: KIND_TICKET, repo: REPO, state: 'yellow', replies: [] };
    const held = { id: 'itm_t', kind: KIND_TICKET, repo: REPO, state, paused: { question: 'itm_q', at: '2026-12-08T09:00:00.000Z', resume }, replies: [] };
    const question = { id: 'itm_q', kind: KIND_QUESTION, repo: REPO, ticket: held.id, blocking: true, replies: [{ from: 'user', text: 'A' }] };
    return { deck: { seq: 0, items: [queued, held, question] }, held, question };
  };
  const moved = deckOf('yellow', 'red'); // a gate1 signed while it was stashed red
  resumeIn(moved.deck, moved.question);
  assert.deepEqual([moved.held.state, ticketQueueOf(moved.deck.items, REPO, 'yellow')[0].id], ['yellow', 'itm_t'], 'never back to red');

  const forged = deckOf('green', 'gate2');
  resumeIn(forged.deck, forged.question);
  assert.deepEqual([forged.held.state, forged.held.paused], ['yellow', undefined], 'an unknown resume reads as a yield');
});
