/** deck-in-memory S1 (spec 10): what the replay counts as frozen, and the store it grows to ten times the size. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { parsesIn } from '../bench-deck.mjs';
import { frozenPer100s, timesStore } from '../bench-replay.mjs';

test('pings over 50 ms are what counts as frozen', () => {
  assert.equal(frozenPer100s([10, 50, 80, 120], 50), 400);
  assert.equal(frozenPer100s([10, 50], 50), 0);
  assert.throws(() => frozenPer100s([], 50), /no ping/, 'a round that measured nothing is not a deck that never froze');
});

const ticket = { id: 'itm_00000000000a', kind: 'ticket', replies: [] };
const question = { id: 'itm_00000000000b', kind: 'question', ticket: ticket.id, replies: [{ from: 'user', text: `see ${ticket.id} and itm_ffffffffffff` }] };
// Its id is the first a naive counter would hand out.
const chat = { id: 'itm_000000000000', kind: 'chat', replies: [] };
const store = () => ({ version: 4, seq: 7, items: [ticket, question, chat], records: [{ repo: '@home/a', record: { slug: 's', ticket: ticket.id } }] });

test('a store ten times the size keeps its ids unique', () => {
  const deck = store();
  const grown = timesStore(deck, 10);
  assert.equal(grown.items.length, 30);
  assert.equal(new Set(grown.items.map((item) => item.id)).size, 30);
  assert.ok(grown.items.every((item) => /^itm_[0-9a-f]{12}$/.test(item.id)));
  assert.equal(grown.records.length, 10);
  assert.deepEqual(deck, store(), 'the store given is not changed');
  assert.deepEqual([grown.version, grown.seq, grown.items.slice(0, 3)], [4, 7, deck.items]);
});

test("a copy's threads and records name that copy's own threads", () => {
  const grown = timesStore(store(), 3);
  const [ofTicket, ofQuestion] = grown.items.slice(6);
  assert.notEqual(ofTicket.id, ticket.id);
  assert.equal(ofQuestion.ticket, ofTicket.id);
  assert.equal(ofQuestion.replies[0].text, `see ${ofTicket.id} and itm_ffffffffffff`, 'a thread the store does not hold keeps its name');
  assert.equal(grown.records[2].record.ticket, ofTicket.id);
});

test('a store once its size is the store, and no size under one is taken', () => {
  assert.deepEqual(timesStore(store(), 1), store());
  assert.throws(() => timesStore(store(), 0), /whole number from 1/);
});

test('a deck that left a marker for its threads has no parse count, never 0', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-marker-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const holds = (deck) => fs.writeFileSync(path.join(dir, 'deck.json'), JSON.stringify(deck));
  holds(store());
  assert.equal(parsesIn(dir, 0), 0);
  holds({ version: 5, store: 'deck.db', decks: {} });
  assert.equal(parsesIn(dir, 0), 'n/a');
});
