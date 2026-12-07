/**
 * stuck-stash S2 (spec 3; §2, §3 Seams, L3, L4): the last answer on a paused ticket resumes it and, in `addReply`'s own
 * write, leaves the pilot one `Resumed <id>` deck line; `stashesDue` names what the yield timers arm, unchanged. Every
 * test takes its own store; nothing touches 4321.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { KIND_QUESTION, KIND_TICKET, messagesOf, ticketQueueOf } from '../items.mjs';
import { YIELD_MS } from '../lanes.mjs';
import { stashesDue } from '../stash.mjs';
import { addReply, listItems, registerRun, setCoPilot, yieldTicket } from '../store.mjs';
import { resumeIn } from '../store-items.mjs';
import { deckOnAPort, postStored, shapedTicketBody } from '../testUtils.mjs';

const REPO = 'D:/work/alpha';
const OTHER = 'D:/work/beta';
const AT = '2026-12-08T10:00:00.000Z';
const PAST = new Date(Date.now() - YIELD_MS - 60_000).toISOString();

const stored = (id) => listItems().find((item) => item.id === id);
const resumedLines = (ticket) => messagesOf(ticket).filter((line) => /^Resumed /.test(line.text));

/** A yellow queue of two, then the held ticket paused by the deck's own yield with two blocking questions on it, neither answered. */
function pausedOnTwo() {
  const yellow = (title) =>
    postStored({ kind: KIND_TICKET, title, body: shapedTicketBody(title), repo: REPO, sliceCount: 3, state: 'yellow' });
  yellow('first');
  yellow('second');
  const ticket = yellow('building');
  setCoPilot(ticket.id, true);
  const ask = (title) =>
    postStored({ kind: KIND_QUESTION, title, body: 'A or B', repo: REPO, ticket: ticket.id, blocking: true, options: ['A', 'B'], recommended: 'A', postedAt: PAST });
  const one = ask('Which?');
  const two = ask('And?');
  yieldTicket(ticket.id, one.id);
  setCoPilot(ticket.id, false); // the drain is over (never-stuck L6)
  return { ticket, one, two };
}

/** The deck as `addReply` holds it, with the ticket paused on `question`. */
function pausedDeck() {
  const ticket = { id: 'itm_t', kind: KIND_TICKET, repo: REPO, state: 'green', paused: { question: 'itm_q1', at: AT }, replies: [] };
  const first = { id: 'itm_y', kind: KIND_TICKET, repo: REPO, state: 'yellow', replies: [] };
  const ask = (id) => ({ id, kind: KIND_QUESTION, repo: REPO, ticket: ticket.id, blocking: true, postedAt: AT, replies: [] });
  const one = ask('itm_q1');
  const two = ask('itm_q2');
  return { deck: { seq: 7, items: [first, ticket, one, two] }, ticket, one, two };
}

test('the last answer resumes and tells the pilot', () => {
  const { deck, ticket, one, two } = pausedDeck();

  one.replies.push({ from: 'user', text: 'A', repliedAt: AT });
  assert.equal(resumeIn(deck, one), undefined, 'one card still open');
  assert.equal(ticket.state, 'green');
  assert.deepEqual(ticket.replies, [], 'no line before the last answer');
  assert.equal(deck.seq, 7, 'no seq spent');

  two.replies.push({ from: 'user', text: 'B', repliedAt: AT });
  assert.equal(resumeIn(deck, two), ticket);
  assert.deepEqual(ticketQueueOf(deck.items, REPO, 'yellow').map((item) => item.id), ['itm_t', 'itm_y'], 'first in the yellow queue');
  assert.equal(ticket.replies.length, 1, 'one line');
  const [line] = ticket.replies;
  assert.deepEqual(
    [line.from, line.text, line.seq],
    ['deck', 'Resumed itm_t: every blocking item answered; it is at the head of yellow', 8],
  );
});

test("the pilot's wait prints it", async (t) => {
  const base = await deckOnAPort(t);
  registerRun({ repo: REPO, pid: process.pid });
  const { ticket, one, two } = pausedOnTwo();
  assert.equal(stored(ticket.id).state, 'green', 'paused by the deck');

  addReply(one.id, 'A');
  assert.deepEqual(resumedLines(stored(ticket.id)), [], 'one card still open');
  addReply(two.id, 'B');

  const after = stored(ticket.id);
  assert.equal(after.state, 'yellow');
  assert.equal(ticketQueueOf(listItems(), REPO, 'yellow')[0].id, ticket.id);
  assert.equal(resumedLines(after).length, 1);

  const said = await callApi(base, 'deck_wait', { since: 0, timeout: 50, repo: REPO, author: '' });
  const replies = JSON.parse(JSON.parse(said).content[0].text).replies.map((reply) => reply.text);
  assert.ok(replies.includes(`Resumed ${ticket.id}: every blocking item answered; it is at the head of yellow`), replies.join(' | '));
});

test('arming is unchanged', () => {
  const posted = '2026-12-08T09:00:00.000Z';
  const due = Date.parse('2026-12-08T09:20:00.000Z');
  const held = { id: 'itm_held', kind: KIND_TICKET, repo: REPO, state: 'yellow', replies: [] };
  const beta = { id: 'itm_beta', kind: KIND_TICKET, repo: OTHER, state: 'yellow', replies: [] };
  const idle = { id: 'itm_idle', kind: KIND_TICKET, repo: REPO, state: 'yellow', replies: [] };
  const ask = (id, ticket, repo, extra = {}) =>
    ({ id, kind: KIND_QUESTION, repo, ticket, blocking: true, postedAt: posted, replies: [], ...extra });
  const items = [
    held, beta, idle,
    ask('itm_a', held.id, REPO),
    ask('itm_b', beta.id, OTHER),
    ask('itm_answered', held.id, REPO, { replies: [{ from: 'user', text: 'A' }] }),
    ask('itm_unheld', idle.id, REPO),
  ];
  const coPilots = { [REPO]: held.id, [OTHER]: beta.id };

  assert.deepEqual(stashesDue(items, coPilots), new Map([
    ['itm_a', { key: 'itm_held', at: due, kind: 'yield' }],
    ['itm_b', { key: 'itm_beta', at: due, kind: 'yield' }],
  ]));
  assert.deepEqual(stashesDue(items, coPilots, due - 1), new Map(), 'nothing due before its 20 minutes');
  assert.deepEqual(stashesDue(items, {}), new Map(), 'no co-pilot, no stash');
});

const callApi = (base, name, args = {}) =>
  new Promise((resolve, reject) => {
    const request = http.request(`${base}/api/tool`, { method: 'POST', agent: false, headers: { 'content-type': 'application/json' } }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve(body));
    });
    request.on('error', reject);
    request.end(JSON.stringify({ name, arguments: args }));
  });
