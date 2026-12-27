/** `deck/store-rows.mjs` (deck-in-memory spec 2, 3): a save writes only the rows it changed, and a load gives the deck back. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { draftOf, settle } from '../deck-draft.mjs';
import { deckSnapshot } from '../store-snapshot.mjs';
import { closeStore, loadTree, openRows, saveTree } from '../store-rows.mjs';
import { addReply, postItem } from '../store.mjs';
import { tempDeck } from '../testUtils.mjs';
import { playWrites, portable } from './fixtures/deck-writes.mjs';

const RECORDED = JSON.parse(fs.readFileSync(new URL('./fixtures/deck-writes.json', import.meta.url), 'utf8'));
// Recorded before a post stored its default agent; the replayed posts store one.
for (const item of RECORDED.stored.items) if (['ticket', 'question', 'report'].includes(item.kind)) item.defaultAgent = 'pilot';

/** An empty database of this test's own, closed before its directory goes. */
const aDatabase = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-rows-'));
  t.after(() => {
    closeStore(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, rows: openRows(dir) };
};

/** The deck a start would load: a connection that has read nothing yet. */
const reopened = (dir) => {
  closeStore(dir);
  return loadTree(openRows(dir));
};

/** `tree` with `change` made to it, as `writeDeck` settles an edited deck. */
const edited = (tree, change) => {
  const draft = draftOf(tree);
  change(draft);
  return settle(draft);
};

const aThread = (n) => ({ id: `itm_${n}`, kind: 'question', title: `Thread ${n}`, replies: [] });
const aDeck = (count) => edited({ version: 4, items: [], seq: 0, grantsStamped: true }, (deck) => {
  deck.items = Array.from({ length: count }, (_, n) => aThread(n));
  deck.records = ['one', 'two', 'three'].map((slug) => ({ repo: '/work/a', record: { slug, state: 'planned' } }));
});

test('one reply writes one thread', (t) => {
  tempDeck(t);
  playWrites(t);
  const { rows } = aDatabase(t);
  saveTree(rows, null, deckSnapshot());
  const before = loadTree(rows);
  const asked = before.items.findIndex((item) => item.kind === 'question');

  const next = edited(before, (deck) => {
    deck.seq += 1;
    deck.items[asked].replies.push({ from: 'user', text: 'Green after all', seq: deck.seq });
    deck.runs[0].lastSeenAt = '2026-12-01T09:00:00.000Z';
  });

  assert.deepEqual(saveTree(rows, before, next).written.sort(), [`items/${before.items[asked].id}`, 'top/runs', 'top/seq']);
  const after = loadTree(rows, before);
  assert.deepEqual(after, next);
  assert.ok(after.items.every((item, i) => i === asked || item === before.items[i]), 'every other thread is the same object');
  assert.equal(after.records, before.records);
  assert.deepEqual(saveTree(rows, after, edited(after, () => {})).written, [], 'nothing changed, nothing written');
});

test('a reply sent the way the page sends it writes one thread', (t) => {
  const dir = tempDeck(t);
  playWrites(t);
  const asked = postItem({ kind: 'question', title: 'One more?', body: 'Say so.' });
  const rows = openRows(dir);
  const before = loadTree(rows);

  addReply(asked.id, 'Yes');

  const after = loadTree(rows, before);
  assert.deepEqual(after.items.filter((item, i) => item !== before.items[i]).map(({ id }) => id), [asked.id], 'only its thread is a new object');
  assert.equal(after.records, before.records);
  assert.equal(reopened(dir).items.find((item) => item.id === asked.id).replies.at(-1).text, 'Yes');
});

test('the same writes leave the same deck', (t) => {
  tempDeck(t);
  const { dir, rows } = aDatabase(t);
  let before = null;
  playWrites(t, () => {
    const next = deckSnapshot();
    saveTree(rows, before, next);
    before = next;
  });

  assert.deepEqual(portable(reopened(dir)), RECORDED);
});

test('a change to the list writes only what moved', (t) => {
  const { dir, rows } = aDatabase(t);
  let tree = aDeck(40);
  saveTree(rows, null, tree);
  const run = (change, written) => {
    closeStore(dir);
    tree = loadTree(openRows(dir));
    const next = edited(tree, change);
    assert.deepEqual(saveTree(openRows(dir), tree, next).written.sort(), written.sort());
    assert.deepEqual(reopened(dir), next);
  };
  run((deck) => { deck.items.push(deck.items.shift()); }, ['items/itm_0']);
  run((deck) => { deck.items.unshift(deck.items.pop()); }, ['items/itm_0']);
  run((deck) => { [deck.items[3], deck.items[4]] = [deck.items[4], deck.items[3]]; }, ['items/itm_4']);
  run((deck) => { deck.items.splice(5, 1); }, ['items/itm_5']);
  run((deck) => { deck.items.splice(5, 0, aThread(5)); }, ['items/itm_5']);
  run((deck) => { deck.records = [deck.records[0], deck.records[2], { repo: '/work/a', record: { slug: 'two', state: 'built' } }]; }, ['records/#2']);
  run((deck) => { deck.records = []; }, ['records/#1', 'records/#2', 'records/#3', 'top/records']);
  run((deck) => { deck.items = []; }, [...Array.from({ length: 40 }, (_, n) => `items/itm_${n}`), 'top/items']);
  run((deck) => { deck.items.push(aThread(1)); }, ['items/itm_1', 'top/items']);
  run((deck) => { delete deck.seq; }, ['top/seq']);
});

test('threads put between the same two, over and over, keep their order', (t) => {
  const { dir } = aDatabase(t);
  saveTree(openRows(dir), null, aDeck(2));
  let tree = reopened(dir);
  for (let n = 2; n < 40; n += 1) {
    const next = edited(tree, (deck) => { deck.items.splice(1, 0, aThread(n)); });
    saveTree(openRows(dir), tree, next);
    tree = next;
  }
  assert.deepEqual(reopened(dir), tree);
});

test('a thread with no id of its own, or another one\'s, is kept', (t) => {
  const { dir, rows } = aDatabase(t);
  const odd = edited({ version: 4, items: [], grantsStamped: true, records: [null] }, (deck) => {
    deck.items = [aThread(1), { ...aThread(1), title: 'Its double' }, null, { title: 'No id' }, 'words', null, { id: '#1', title: 'A key' }];
  });
  saveTree(rows, null, odd);
  const loaded = reopened(dir);
  assert.deepEqual(loaded, odd);
  const next = edited(loaded, (deck) => { deck.items.splice(0, 1); });
  saveTree(openRows(dir), loaded, next);
  assert.deepEqual(reopened(dir), next);
});

test('a deck is saved only over a tree of its own database', (t) => {
  const { rows } = aDatabase(t);
  const deck = aDeck(1);
  assert.throws(() => saveTree(rows, deck, deck), /its own database/);
  assert.throws(() => loadTree(rows, deck), /its own database/);
});
