/**
 * resume-handed-needs S2: a capped open read names what it left out (spec 5, L6).
 * `openWindow` keeps the newest `limit` open threads and names the rest by id; a pilot's `deck_read` carries that.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_REPORT } from '../items.mjs';
import { openWindow } from '../read.mjs';
import { callTool } from '../server-tools.mjs';
import { listItems } from '../store.mjs';
import { postStored, tempDeck } from '../testUtils.mjs';

const REPO = path.resolve('D:/work/alpha');
const at = (n) => new Date(Date.UTC(2026, 11, 6, 0, n)).toISOString();
const thread = (n) => ({ id: `q${n}`, kind: 'question', title: `Q${n}`, body: 'b', postedAt: at(n), replies: [] });
const report = (n) => ({ id: `r${n}`, kind: KIND_REPORT, title: `R${n}`, body: 'b', postedAt: at(n), replies: [] });
const read = (args) => JSON.parse(callTool('deck_read', { open: true, repo: REPO, ...args }).content[0].text);

test('25 open threads name 5 left out', () => {
  const items = Array.from({ length: 25 }, (_, n) => thread(n));
  const window = openWindow(items, 20);
  assert.equal(window.items.length, 20);
  assert.deepEqual(window.leftOut, { count: 5, ids: ['q4', 'q3', 'q2', 'q1', 'q0'] });
});

test('the ids named are at most 20, the count is all of them', () => {
  const items = Array.from({ length: 60 }, (_, n) => thread(n));
  const { leftOut } = openWindow(items, 10);
  assert.equal(leftOut.count, 50);
  assert.equal(leftOut.ids.length, 20);
  assert.equal(leftOut.ids[0], 'q49');
});

test('reports past the cap are not left out', () => {
  const items = [...Array.from({ length: 10 }, (_, n) => report(n)), ...Array.from({ length: 18 }, (_, n) => thread(100 + n))];
  const window = openWindow(items, 20);
  assert.equal('leftOut' in window, false);
  assert.equal(window.items.length, 20, '18 threads and 3 reports are 21, the oldest report is cut');
});

test('the pilot read says it', (t) => {
  tempDeck(t);
  for (let n = 0; n < 25; n += 1) postStored({ kind: 'question', title: `Q${n}`, body: 'b', repo: REPO });
  for (const brief of [true, false]) {
    const answer = read({ brief });
    assert.equal(answer.items.length, 20, `brief ${brief}`);
    assert.equal(answer.leftOut.count, 5, `brief ${brief}`);
    assert.equal(answer.leftOut.ids.length, 5);
  }
  assert.equal('leftOut' in read({ open: false }), false, 'a read of every item names nothing');
  assert.equal('leftOut' in read({ id: listItems()[0].id }), false, 'a read by id names nothing');
  assert.equal(read({ limit: 100, brief: true }).leftOut.count, 5, 'a widened limit is clamped and still names the rest');
});

test('a read that leaves nothing out has no leftOut key', (t) => {
  tempDeck(t);
  for (let n = 0; n < 20; n += 1) postStored({ kind: 'question', title: `Q${n}`, body: 'b', repo: REPO });
  assert.equal('leftOut' in read({ brief: true }), false);
});
