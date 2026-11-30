/**
 * deck-ui-keyboard-speed S7: a reply's write reads the store once, and the timers a change arms read the shared
 * store snapshot rather than the file once each (spec 4b, A3, L5). Each read is counted where it opens `deck.json`. The
 * store is a temp `PILOT_DECK_DIR`; nothing here touches 4321 or `~/.claude/pilot/`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { tempDeck } from '../testUtils.mjs';

const { addReply, listItems, postItem, resolveItem } = await import('../store.mjs');
const { snapshotParses } = await import('../store-snapshot.mjs');
const { armConflicts, armCrewWaits, armDefaults, armIdle, armYields } = await import('../server-wait.mjs');

const REPO = path.join('D:', 'work', 'one-read');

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

test('a reply on an open thread reads the store once', (t) => {
  tempDeck(t);
  const question = postItem({ kind: 'question', title: 'A or B', body: 'Which?', repo: REPO, author: '' });

  const reads = readsOf(t, () => addReply(question.id, 'A'));

  assert.equal(reads, 1);
});

test('a reply on a closed thread reads again after the reopen, and lands', (t) => {
  tempDeck(t);
  const question = postItem({ kind: 'question', title: 'A or B', body: 'Which?', repo: REPO, author: '' });
  resolveItem(question.id, 'Settled: A');

  const reads = readsOf(t, () => addReply(question.id, 'B after all'));

  assert.equal(reads, 3, 'the reply, the reopen and the write each read');
  const thread = listItems().find((item) => item.id === question.id);
  assert.equal(thread.resolution, undefined);
  assert.equal(thread.replies.at(-1).text, 'B after all');
});

test("a change's timers read the store once between them", (t) => {
  tempDeck(t);
  postItem({ kind: 'question', title: 'Open', body: 'Which?', repo: REPO, author: '' });

  const before = snapshotParses();
  armConflicts();
  armYields();
  armIdle();
  armCrewWaits();
  armDefaults();

  assert.equal(snapshotParses() - before, 1, 'the five timers share exactly one parse of the store');
});
