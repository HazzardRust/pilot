/**
 * deck-never-blocks S15 (spec 4): a request that writes while the start's encoder warm-up runs waits for it, in order,
 * and everything that only reads is answered meanwhile. Each test says what came before what, never how long it took.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { warmEncoder } from '../daemon.mjs';
import { KIND_QUESTION } from '../items.mjs';
import { listItems, postItem, repliesSince } from '../store.mjs';
import { deckOnAPort, postStored } from '../testUtils.mjs';
import { holdWrites, writeTurn } from '../write-line.mjs';

const REPO = path.join('D:', 'work', 'line');
const ask = () => postItem({ kind: KIND_QUESTION, title: 'Which?', body: 'A or B', repo: REPO, author: '' }).id;
const said = (id) => listItems().find((item) => item.id === id).replies.map((reply) => reply.text);
const reply = (base, id, text) => fetch(`${base}/reply`, { method: 'POST', body: new URLSearchParams({ id, text }), redirect: 'manual' });
const tool = (base, name, args, signal) =>
  fetch(`${base}/api/tool`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, arguments: args }), signal });

/** A warm-up that ends when the test says, writes held until then; ended with the test, so none outlives it. */
function aWarmUp(t) {
  let end;
  holdWrites(new Promise((resolve) => (end = resolve)));
  t.after(async () => {
    end();
    await writeTurn();
  });
  return end;
}

/** How many posts any deck here has read the body of. */
let bodies = 0;
const { emit } = http.Server.prototype;
http.Server.prototype.emit = function (event, request, ...rest) {
  if (event === 'request' && request.method === 'POST') request.once('end', () => (bodies += 1));
  return emit.call(this, event, request, ...rest);
};

/** Settles once `count` posts more than at the call have been read, and a turn after for what each does next. */
async function bodiesRead(count) {
  for (const goal = bodies + count; bodies < goal; ) await nextTurn();
  await nextTurn();
}

test('a press during the warm-up waits for it, and the deck answers reads meanwhile', async (t) => {
  const base = await deckOnAPort(t);
  const id = ask();
  const seen = postStored({ kind: KIND_QUESTION, title: 'Seen', body: 'A or B', repo: REPO, resolution: 'A.', resolvedAt: new Date().toISOString(), notice: true }).id;
  const noticed = () => listItems().find((item) => item.id === seen).notice;
  const read = bodiesRead(1);
  const end = aWarmUp(t);

  const pressed = reply(base, id, 'pressed');
  const opened = fetch(`${base}/thread/${seen}`);
  await read;
  for (const page of ['/api/health', '/', `/thread/${id}`]) assert.equal((await fetch(`${base}${page}`)).status, 200, page);
  assert.deepEqual([said(id), noticed()], [[], true], 'nothing is stored before the warm-up ends');
  end();

  assert.equal((await pressed).status, 303);
  assert.equal((await opened).status, 200);
  assert.deepEqual([said(id), noticed()], [['pressed'], undefined]);
});

test('a warm-up that fails lets every waiting write through', async (t) => {
  const base = await deckOnAPort(t);
  const id = ask();
  const logged = [];
  holdWrites(warmEncoder({ read: () => { throw new Error('store unreadable'); }, log: (line) => logged.push(line) }));
  assert.equal((await reply(base, id, 'after a logged failure')).status, 303);
  assert.match(logged.join('\n'), /store unreadable/);

  const read = bodiesRead(2);
  let fail;
  holdWrites(new Promise((_, reject) => (fail = reject)));
  const waiting = [reply(base, id, 'one'), tool(base, 'deck_reply', { id, text: 'two' })];
  await read;
  assert.deepEqual(said(id), ['after a logged failure']);
  fail(new Error('no warm-up'));

  assert.deepEqual((await Promise.all(waiting)).map((response) => response.status), [303, 200]);
  assert.deepEqual(said(id).toSorted(), ['after a logged failure', 'one', 'two']);
});

test('presses during the warm-up are each stored once, in the order they arrived, a turn apart', async (t) => {
  const base = await deckOnAPort(t);
  const id = ask();
  const texts = ['one', 'two', 'three', 'four'];
  const end = aWarmUp(t);
  const waiting = [];
  for (const text of texts) {
    const read = bodiesRead(1);
    waiting.push(reply(base, id, text));
    await read;
  }
  assert.deepEqual(said(id), []);
  const stored = [];
  const watch = (async () => {
    for (; stored.at(-1) !== texts.length; await nextTurn()) if (said(id).length !== stored.at(-1)) stored.push(said(id).length);
  })();
  end();

  await Promise.all([...waiting, watch]);
  assert.deepEqual(said(id), texts);
  assert.deepEqual(stored, [0, 1, 2, 3, 4], 'the deck had a turn between each two');
});

test('a wait whose session hung up during the warm-up takes no reply', async (t) => {
  const base = await deckOnAPort(t);
  const id = ask();
  const end = aWarmUp(t);
  const read = bodiesRead(2);
  const waiting = reply(base, id, 'for a live session');
  const session = new AbortController();
  const gone = tool(base, 'deck_wait', { author: 'pilot', repo: REPO, untaken: true, timeout: 1000 }, session.signal).catch((err) => err.name);
  await read;
  session.abort();
  assert.equal(await gone, 'AbortError');
  await fetch(`${base}/api/health`);
  end();

  await waiting;
  await writeTurn();
  await fetch(`${base}/api/health`);
  assert.equal(repliesSince(0, Infinity).replies.find((each) => each.itemId === id).deliveredAt, undefined);
});
