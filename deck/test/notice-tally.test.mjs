/**
 * press-read-once S2: each change notice names its source (spec 5). The tally counts, per source, the notices
 * sent and those that carried no store write, and `/api/health` shows it. The store is a temp
 * `PILOT_DECK_DIR` and the deck a port of this test's own; nothing here touches 4321.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import './no-open.mjs';
import { deckOnAPort, tempDeck } from '../testUtils.mjs';

const { postItem } = await import('../store.mjs');
const { noteNotice, noticeTally } = await import('../notice-tally.mjs');

const DECK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.join('D:', 'work', 'notices');

test('a notice with no store write between is unwritten, one after a write is not', (t) => {
  tempDeck(t);
  noteNotice('test-baseline');
  noteNotice('test-quiet');
  assert.deepEqual(noticeTally()['test-quiet'], { sent: 1, unwritten: 1 });

  postItem({ kind: 'question', title: 'Wrote', body: 'A or B', repo: REPO, author: '' });
  noteNotice('test-wrote');
  assert.deepEqual(noticeTally()['test-wrote'], { sent: 1, unwritten: 0 });
});

/** Every `.mjs` under `deck/`, its test folders aside. */
function deckSources(dir = DECK) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'test' || entry.name === 'node_modules' ? [] : deckSources(full);
    return entry.name.endsWith('.mjs') ? [full] : [];
  });
}

// A call with empty parentheses, or the function handed to something that calls it with none.
const UNTAGGED = [
  /\b(?:announceChange|announce)(?:\?\.)?\(\s*\)/g,
  /\b(?:queueMicrotask|setTimeout|setImmediate|nextTick|logged|then|catch|finally)\(\s*(?:deps\.)?(?:announceChange|announce)\s*[,)]/g,
];

test('no change notice in the deck goes out without a source', () => {
  const found = deckSources().flatMap((file) => {
    const text = fs.readFileSync(file, 'utf8');
    return UNTAGGED.flatMap((pattern) => [...text.matchAll(pattern)].map((hit) => `${path.relative(DECK, file)}: ${hit[0]}`));
  });
  assert.deepEqual(found, [], `${found.length} untagged:\n${found.join('\n')}`);
});

test('health shows the tally, roster arrivals among it', async (t) => {
  const base = await deckOnAPort(t);
  const arrive = (agentId) =>
    fetch(`${base}/api/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentId, agentType: 'general-purpose', cwd: REPO }),
    });
  assert.equal((await arrive('noticeagent000001')).status, 200);
  assert.equal((await arrive('noticeagent000002')).status, 200);

  const health = await (await fetch(`${base}/api/health`)).json();
  assert.ok(health.notices['roster-join'].sent >= 2, JSON.stringify(health.notices));
  assert.ok(health.notices['roster-join'].unwritten >= 1, JSON.stringify(health.notices));
});
