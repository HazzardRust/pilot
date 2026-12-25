/**
 * deck-ui-keyboard-speed S1: `deckSnapshot`, the one parsed store the view and the parked waits
 * share (spec 4, A3, L5). The store is a temp `PILOT_DECK_DIR`; nothing here touches 4321 or
 * `~/.claude/pilot/`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { tempDeck } from '../testUtils.mjs';

const { postItem, repliesSince } = await import('../store.mjs');
const { deckSnapshot, snapshotParses } = await import('../store-snapshot.mjs');
const { readDeck } = await import('../view/reads.mjs');
const { viewOf } = await import('../view/index.mjs');

const REPO = path.join('D:', 'work', 'snapshot');
const ask = (title) => postItem({ kind: 'question', title, body: 'A or B', repo: REPO, author: '' });

test('a view and five parked waits parse nothing after a change made here', (t) => {
  tempDeck(t);
  ask('First');
  deckSnapshot();
  const before = snapshotParses();

  ask('Second');
  viewOf(readDeck(), { screen: 'home' });
  for (let wait = 0; wait < 5; wait += 1) repliesSince(0, Infinity);

  assert.equal(snapshotParses() - before, 0);
});

test('an unchanged store is not re-read', (t) => {
  tempDeck(t);
  ask('Only');
  const first = deckSnapshot();
  const parses = snapshotParses();

  assert.equal(deckSnapshot(), first);
  assert.equal(snapshotParses(), parses);
});

test("another process's write is seen", (t) => {
  tempDeck(t);
  ask('Mine');
  assert.deepEqual(deckSnapshot().items.map((item) => item.title), ['Mine']);

  const core = pathToFileURL(path.join(import.meta.dirname, '..', 'store-core.mjs')).href;
  const writer = [
    `const { readDeck, writeDeck } = await import(${JSON.stringify(core)});`,
    'const deck = readDeck();',
    "deck.items.push({ ...deck.items[0], id: 'itm_0000000000c1', title: 'Theirs' });",
    'writeDeck(deck);',
  ].join('\n');
  execFileSync(process.execPath, ['--input-type=module', '-e', writer], { env: process.env });

  assert.deepEqual(deckSnapshot().items.map((item) => item.title), ['Mine', 'Theirs']);
});

test('the snapshot cannot be changed by a reader', (t) => {
  tempDeck(t);
  ask('Frozen');
  const [item] = deckSnapshot().items;

  assert.throws(() => {
    item.title = 'Changed';
  }, TypeError);
  assert.throws(() => deckSnapshot().items.push(item), TypeError);
});
