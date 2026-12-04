/**
 * S2 of blocking-bar: a stamped poster's blocking question carries a line-start `Bar: <class> — <why>`
 * naming one of the four costly classes, or the deck refuses it (spec 1, L1, L2, A2). Every test takes
 * its own store; nothing touches 4321.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_QUESTION, KIND_TICKET } from '../items.mjs';
import { barGaps } from '../question-shape.mjs';
import { postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const { DeckRefusal, listItems, postItem } = await import('../store.mjs');

const REPO = path.resolve('D:/work/pilot');
const ASK = 'Rename the column now?\n\nRecommended: rename it.\nResearch: none, scope call';
const BARRED = `${ASK}\nBar: data — the rename drops rows`;
const blocking = (author, title = 'Rename the column?') => ({ kind: KIND_QUESTION, blocking: true, title, author });

const aTicket = () => postStored({ kind: KIND_TICKET, title: 'Rename', body: shapedTicketBody('Rename'), repo: REPO, sliceCount: 60, state: 'yellow' });
const aBlockingQuestion = (ticket, body, author) => ({
  kind: KIND_QUESTION, title: 'Rename the column?', body, repo: REPO, options: ['rename it', 'keep it'], recommended: 'rename it', ticket: ticket.id, blocking: true, author,
});
const refusedNaming = (...words) => (error) => error instanceof DeckRefusal && words.every((word) => error.message.includes(word));
const NAMES = ['schema', 'trust', 'api', 'data', 'else post it plain with recommended; the deck takes it at 20 min'];

test('an unbarred blocking question is refused', (t) => {
  const gaps = barGaps(ASK, blocking('pilot:pilot'));
  assert.equal(gaps.length, 1);
  for (const name of NAMES) assert.ok(gaps[0].includes(name), name);

  tempDeck(t);
  const ticket = aTicket();
  assert.throws(() => postItem(aBlockingQuestion(ticket, ASK, 'pilot:pilot')), refusedNaming('a blocking question states its bar', ...NAMES));
  assert.equal(listItems().filter((item) => item.kind === KIND_QUESTION).length, 0, 'nothing stored');
});

test('a barred one is stored', (t) => {
  assert.deepEqual(barGaps(BARRED, blocking('pilot:pilot')), []);
  assert.deepEqual(barGaps(`${ASK}\n  Bar: Schema: the migration is not additive`.replaceAll('\n', '\r\n'), blocking('pilot:pilot')), [], 'an indented CRLF line with a : separator');
  assert.deepEqual(barGaps(`${ASK}\nBar: trust - the token reaches a third party`, blocking('')), [], 'a - separator');

  tempDeck(t);
  const stored = postItem(aBlockingQuestion(aTicket(), BARRED, 'pilot:pilot'));
  assert.equal(stored.blocking, true);
  assert.ok(listItems().some((item) => item.id === stored.id));
});

test('every stamped poster is held to it', (t) => {
  for (const author of ['pilot:pilot-opportunity-analyst', '']) {
    assert.equal(barGaps(ASK, blocking(author)).length, 1, JSON.stringify(author));
  }

  tempDeck(t);
  assert.throws(() => postItem(aBlockingQuestion(aTicket(), ASK, 'pilot:pilot-opportunity-analyst')), refusedNaming('Bar:', 'schema'));
});

test('only the pilot may post a Blocked: question without a bar', (t) => {
  const blockedAsk = (author) => ({ ...aBlockingQuestion(aTicket(), ASK, author), title: 'Blocked: npm publish', recommended: 'Skip it', options: ['I ran it', 'Skip it'] });
  assert.equal(barGaps(ASK, blocking('pilot:pilot-co-pilot', 'Blocked: npm publish')).length, 1, 'a co-pilot is held to the bar');

  tempDeck(t);
  assert.throws(() => postItem(blockedAsk('pilot:pilot-co-pilot')), refusedNaming('Bar:', 'schema'));
  assert.equal(listItems().filter((item) => item.kind === KIND_QUESTION).length, 0, 'nothing stored');
  assert.equal(postItem(blockedAsk('pilot:pilot')).blocking, true, 'the pilot hand-posts one');
});

test('unstamped and blocked steps pass', () => {
  assert.deepEqual(barGaps(ASK, blocking(undefined)), [], 'unstamped');
  assert.deepEqual(barGaps(ASK, blocking('pilot:pilot', 'Blocked: git push origin main')), [], 'a Blocked: step from the pilot');
  assert.deepEqual(barGaps(ASK, { kind: KIND_QUESTION, blocking: false, title: 'Rename?', author: 'pilot:pilot' }), [], 'a plain question');
  assert.deepEqual(barGaps(ASK, { kind: 'walkthrough', blocking: true, title: 'Walk it', author: 'pilot:pilot-qa' }), [], 'not a question');
  for (const line of ['Bar: nonsense — x', 'Bar: data —', 'Bar: data', 'We said Bar: data — rows go.', 'Bar: database — x']) {
    assert.equal(barGaps(`${ASK}\n${line}`, blocking('pilot:pilot')).length, 1, line);
  }
});
