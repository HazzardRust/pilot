/**
 * deck-in-memory S11, spec 8 and 10: the record answer finds each reply's thread in the lookup table, so what it
 * looks at grows with the store and not with its square, and it answers what the search answered.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { tempDeck } from '../testUtils.mjs';

const { recordAnswer } = await import('../record-answer.mjs');
const { ownerFilter, parkedTicketOf, repliesSince } = await import('../store.mjs');
const { deckSnapshot } = await import('../store-snapshot.mjs');
const { emptyDeck } = await import('../store-file.mjs');

const REPO = path.resolve('D:/work/cost');
const AT = '2026-12-20T10:00:00.000Z';
const id = (n) => `itm_${String(n).padStart(12, '0')}`;
const item = (n, kind, more = {}) => ({ id: id(n), kind, title: `${kind} ${n}`, body: '', repo: REPO, postedAt: AT, replies: [], ...more });

/** One group: a parked, an open and a resolved ticket, each with a walkthrough, a walkthrough naming no stored ticket, and a question. */
const group = (at, seq) => [
  item(at, 'ticket', { state: 'green' }),
  item(at + 1, 'ticket', { state: 'red' }),
  item(at + 2, 'ticket', { state: 'green', resolvedAt: AT }),
  ...[at, at + 1, at + 2, 999999].map((ticket, n) => item(at + 3 + n, 'walkthrough', { ticket: id(ticket), owner: 'qa' })),
  item(at + 7, 'question'),
].map((each, n) => (each.kind === 'ticket' ? each : { ...each, replies: [{ from: 'user', text: `r${n}`, repliedAt: AT, seq: seq + n }] }));

function store(groups) {
  const items = Array.from({ length: groups }, (_, g) => group(g * 10 + 1, g * 10 + 1)).flat();
  fs.writeFileSync(path.join(process.env.PILOT_DECK_DIR, 'deck.json'), JSON.stringify({ ...emptyDeck(), items, seq: groups * 10 }));
}

test('the record answer is the same from the table as from the search', (t) => {
  tempDeck(t);
  store(1);
  const { items } = deckSnapshot();
  assert.ok(Object.isFrozen(items));
  const { replies } = repliesSince(0);
  assert.deepEqual(replies.map((reply) => reply.itemId), [4, 5, 6, 7, 8].map(id));
  const parked = [id(1), undefined, undefined, undefined, undefined]; // the open green ticket alone: not the red, the resolved or the missing one
  assert.deepEqual(replies.map((reply) => parkedTicketOf(items, reply)), parked);
  assert.deepEqual(replies.map((reply) => parkedTicketOf([...items], reply)), parked);
  assert.deepEqual(replies.filter(ownerFilter('pilot')).map((reply) => reply.itemId), [4, 8].map(id));
  assert.deepEqual(replies.filter(ownerFilter('qa')).map((reply) => reply.itemId), [5, 6, 7].map(id));
});

test('a repeated id still finds the walkthrough behind another kind', () => {
  const items = [item(1, 'ticket', { state: 'green' }), item(2, 'question'), item(2, 'walkthrough', { ticket: id(1) })];
  for (const held of [items, Object.freeze([...items])]) assert.equal(parkedTicketOf(held, { itemId: id(2) }), id(1));
});

/** How many times a search of an array hands a thread to its test while `run` runs. */
function looks(run) {
  const names = ['find', 'findLast', 'findIndex', 'filter', 'some', 'flatMap'];
  const real = names.map((name) => Array.prototype[name]);
  let count = 0;
  names.forEach((name, n) => {
    Array.prototype[name] = function counted(test, self) {
      return real[n].call(this, (each, ...rest) => {
        if (each?.id?.startsWith?.('itm_')) count += 1;
        return test.call(self, each, ...rest);
      });
    };
  });
  try {
    run();
  } finally {
    names.forEach((name, n) => (Array.prototype[name] = real[n]));
  }
  return count;
}

test('the items the record answer looks at grow with the store, not with its square', (t) => {
  tempDeck(t);
  const cost = (groups) => {
    store(groups);
    deckSnapshot();
    return looks(() => recordAnswer(new URLSearchParams({ repo: REPO })));
  };
  const small = cost(25);
  const large = cost(100);
  assert.ok(large < small * 6, `4 times the store: ${small} looks became ${large}`);
});
