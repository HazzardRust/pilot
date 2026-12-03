/**
 * stoppers-recount S1: `storeItems` is the one union of deck.json and every month archive (spec 1; L2, L7).
 *
 * Every test builds its own store directory. The archive is written by `archiveOld`, never by hand.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { tempDeck } from '../testUtils.mjs';

const { archiveOld } = await import('../store.mjs');
const { archiveRows, storeItems } = await import('../archive.mjs');
const { storeDir } = await import('../store-dir.mjs');

const NOW = new Date('2026-10-17T12:00:00.000Z');
const OLD = '2026-09-01T10:00:00.000Z';
const repo = path.resolve('C:/repo');
const chat = (id, over = {}) => ({ id, kind: 'chat', repo, title: id, createdAt: OLD, resolvedAt: OLD, resolution: 'settled', ...over });
const deckFile = () => path.join(storeDir(), 'deck.json');
const writeLive = (items) => fs.writeFileSync(deckFile(), `${JSON.stringify({ version: 4, items, runs: [], seq: 9 }, null, 2)}\n`, 'utf8');

/** A store whose archive holds itm_a and itm_c, and whose live deck holds itm_b, itm_c (marked) and an open question. */
function seed(t) {
  tempDeck(t);
  writeLive([chat('itm_a'), chat('itm_c')]);
  archiveOld({ now: NOW });
  writeLive([chat('itm_b'), chat('itm_c', { marker: 'live' }), { id: 'itm_open', kind: 'question', repo, title: 'open', createdAt: OLD }]);
}

test('one item per id, the live copy first', (t) => {
  seed(t);

  const items = storeItems(storeDir()).filter((item) => item.id !== 'itm_open');

  assert.deepEqual(items.map((item) => item.id).sort(), ['itm_a', 'itm_b', 'itm_c']);
  assert.equal(items.find((item) => item.id === 'itm_c').marker, 'live');
});

test('an open item is kept, and the archive rows still list none', (t) => {
  seed(t);

  assert.ok(storeItems(storeDir()).some((item) => item.id === 'itm_open'));
  assert.ok(archiveRows().some((row) => row.id === 'itm_a'), 'the settled rows are still listed');
  assert.ok(!archiveRows().some((row) => row.id === 'itm_open'));
});

test('a stray deck file is not read', (t) => {
  seed(t);
  const stray = chat('itm_d');
  for (const name of ['deck.json.bak', 'deck.v3-2026-11-30.json', 'deck.json.replaced-2026-11-21']) {
    fs.writeFileSync(path.join(storeDir(), name), JSON.stringify({ version: 4, items: [stray] }), 'utf8');
  }

  assert.ok(!storeItems(storeDir()).some((item) => item.id === 'itm_d'));
});
