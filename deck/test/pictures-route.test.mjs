/**
 * `POST /pictures` (walkthrough-pictures S1): it starts an agent, so only the deck's own page may press it, and only on an
 * open walkthrough. `no-open.mjs` turns starts off, so an accepted press writes why on the thread and starts nothing.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { listItems, postItem, resolveItem } from '../store.mjs';
import { deckOnAPort } from '../testUtils.mjs';

const REPO = 'D:/work/pictures';
const QA = 'pilot:pilot-qa';

test('only the page presses it', async (t) => {
  // The route starts a helper in the user's own home, so this process gets another.
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-pictures-home-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  t.after(() => {
    for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const base = await deckOnAPort(t);
  const walkthrough = () => postItem({ kind: 'walkthrough', title: 'Orders', body: 'The made-up orders at `127.0.0.1:4999`, a test page.', repo: REPO, author: QA, url: 'http://127.0.0.1:4999/', screens: ['Open the page.'] }).id;
  const press = (id, headers = { origin: base }) =>
    fetch(`${base}/pictures`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams({ id }) });
  const replies = (id) => listItems().find((item) => item.id === id).replies ?? [];

  const open = walkthrough();
  for (const headers of [{}, { origin: 'http://127.0.0.1:4999' }, { origin: 'http://evil.example' }, { origin: 'null' }]) {
    assert.equal((await press(open, headers)).status, 403, JSON.stringify(headers));
  }
  assert.deepEqual(replies(open), [], 'and nothing was tried');

  assert.equal((await press('itm_000000000000')).status, 404);
  assert.equal((await press(postItem({ kind: 'question', title: 'Which?', body: 'A or B', repo: REPO, author: '' }).id)).status, 409);
  const closed = walkthrough();
  resolveItem(closed, 'Not needed.', QA);
  assert.equal((await press(closed)).status, 409);

  const taken = await press(open);
  assert.equal(taken.status, 303);
  assert.equal(taken.headers.get('location'), `/thread/${open}`);
  assert.match(replies(open).at(-1).text, /^No screenshots: the helper could not start/, 'the press went through');
});
