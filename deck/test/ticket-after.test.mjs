/**
 * `deck_ticket after` (waiting-on-you spec 4; L2, L5, A5): what a ticket starts after, stored as ids, replaced whole and
 * checked as it is set.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DeckRefusal, archiveOld, listItems, mergeTicket, setAfter, takeTicket } from '../store.mjs';
import { callTool } from '../server.mjs';
import { heldBy } from '../waiting.mjs';
import { postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const REPO = 'D:/work/alpha';
const ticket = (title, more = {}) => postStored({ kind: 'ticket', title, body: shapedTicketBody(title), repo: REPO, state: 'yellow', ...more });
const stored = (id) => listItems().find((item) => item.id === id).startsAfter;
const refuses = (act, words) => assert.throws(act, (err) => err instanceof DeckRefusal && words.every((word) => err.message.includes(word)));

test('the list is stored, replaced whole and cleared', (t) => {
  tempDeck(t);
  const [a, b, c] = ['a', 'b', 'c'].map((title) => ticket(title));
  assert.deepEqual(setAfter(a.id, [b.id, b.id]).startsAfter, [b.id]);
  setAfter(a.id, [c.id]);
  assert.deepEqual(stored(a.id), [c.id]);
  setAfter(a.id, []);
  assert.equal(stored(a.id), undefined);
});

test('itself, a circle, an unknown id, another repository\'s and a list that is none are refused by name, and store nothing', (t) => {
  tempDeck(t);
  const [a, b, c] = ['a', 'b', 'c'].map((title) => ticket(title));
  const other = ticket('other', { repo: 'D:/work/beta' });
  setAfter(b.id, [c.id]);
  setAfter(c.id, [a.id]);
  refuses(() => setAfter(a.id, [a.id]), [a.id, 'itself']);
  refuses(() => setAfter(a.id, [b.id]), [a.id, b.id, 'circle']);
  refuses(() => setAfter(a.id, ['itm_nowhere']), ['itm_nowhere']);
  refuses(() => setAfter(a.id, [other.id]), [other.id, 'repository']);
  refuses(() => setAfter(a.id, undefined), ['after']);
  refuses(() => setAfter(a.id, [7]), ['after']);
  assert.equal(stored(a.id), undefined);
});

test('the pilot and the architect set it, and no other author', async (t) => {
  tempDeck(t);
  const [a, b] = ['a', 'b'].map((title) => ticket(title));
  const call = (more) => callTool('deck_ticket', { id: a.id, action: 'after', after: [b.id], ...more });
  for (const author of ['qa', 'implementer', 'co-pilot', 'explorer']) assert.throws(() => call({ author }), DeckRefusal, author);
  assert.equal(stored(a.id), undefined);
  assert.match((await call({ author: 'architect' })).content[0].text, new RegExp(b.id));
  assert.deepEqual(stored(a.id), [b.id]);
  assert.match((await call({ after: [] })).content[0].text, /nothing/);
});

test('a wait on a merged ticket outlives the merged ticket\'s archiving', (t) => {
  tempDeck(t);
  const [host, merged, waits] = ['host', 'merged', 'waits'].map((title) => ticket(title, { state: 'red' }));
  setAfter(waits.id, [merged.id]);
  takeTicket(host.id);
  mergeTicket(merged.id);
  archiveOld({ now: new Date(Date.now() + 3 * 24 * 60 * 60_000) });
  assert.deepEqual(heldBy(listItems().find((item) => item.id === waits.id), listItems()), [host.id]);
});

test('a merge hands on what the merged ticket starts after, less the ticket it joins', (t) => {
  tempDeck(t);
  const [host, merged, first, second] = ['host', 'merged', 'first', 'second'].map((title) => ticket(title, { state: 'red' }));
  setAfter(host.id, [first.id]);
  setAfter(merged.id, [first.id, second.id, host.id]);
  takeTicket(host.id);
  mergeTicket(merged.id);
  assert.deepEqual(stored(host.id), [first.id, second.id]);
});
