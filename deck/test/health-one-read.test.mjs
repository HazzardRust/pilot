/**
 * deck-view-worker S4: `/api/health` reads the shared store snapshot, not the file, so a deck pinged while views
 * build on the worker does not parse the whole store per ping (spec 4). Each read is counted where it opens
 * `deck.json`, as store-one-read does. The store is a temp `PILOT_DECK_DIR`; nothing here touches 4321 or
 * `~/.claude/pilot/`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { tempDeck } from '../testUtils.mjs';

const { addReply, postItem } = await import('../store.mjs');
const { healthOf } = await import('../health.mjs');

const REPO = path.join('D:', 'work', 'health-one-read');

/** How many times `run` opens `deck.json` to read it. */
function readsOf(t, run) {
  let reads = 0;
  const open = fs.openSync;
  t.mock.method(fs, 'openSync', function (file, flags, ...rest) {
    if (String(file).endsWith('deck.json') && (flags === undefined || flags === 'r')) reads += 1;
    return open.call(this, file, flags, ...rest);
  });
  run();
  t.mock.restoreAll();
  return reads;
}

test('ten health pings read the store at most once between changes', (t) => {
  tempDeck(t);
  postItem({ kind: 'question', title: 'Open', body: 'Which?', repo: REPO, author: '' });

  const reads = readsOf(t, () => {
    for (let ping = 0; ping < 10; ping += 1) healthOf();
  });

  assert.ok(reads <= 1, `ten pings read the store ${reads} times`);
});

test('a ping after a reply carries the reply’s seq', (t) => {
  tempDeck(t);
  const question = postItem({ kind: 'question', title: 'A or B', body: 'Which?', repo: REPO, author: '' });
  const before = healthOf().seq;

  addReply(question.id, 'A');

  assert.equal(healthOf().seq, before + 1);
});
