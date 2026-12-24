/**
 * deck-never-blocks S15 (spec 4): a request that writes while the start's encoder warm-up runs waits for it, in order,
 * and everything that only reads is answered meanwhile. Each test says what came before what, never how long it took.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { warmEncoder } from '../daemon.mjs';
import { KIND_QUESTION } from '../items.mjs';
import { addReply, listItems, postItem, repliesSince } from '../store.mjs';
import { deckOnAPort, postStored } from '../testUtils.mjs';
import { holdWrites, startTurns, tellPagesOf, writeTurn } from '../write-line.mjs';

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
/** Each `/api/tool` answer whose sender is gone, once the deck knows it. */
let hungUp = 0;
const { emit } = http.Server.prototype;
http.Server.prototype.emit = function (event, request, response) {
  if (event === 'request' && request.method === 'POST') request.once('end', () => (bodies += 1));
  if (event === 'request' && request.url === '/api/tool') response.once('close', () => (hungUp += response.writableFinished ? 0 : 1));
  return emit.call(this, event, request, response);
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
  holdWrites(new Promise((_, reject) => (fail = reject)), { log: (line) => logged.push(line) });
  const waiting = [reply(base, id, 'one'), tool(base, 'deck_reply', { id, text: 'two' })];
  await read;
  assert.deepEqual(said(id), ['after a logged failure']);
  fail(new Error('no warm-up'));

  assert.deepEqual((await Promise.all(waiting)).map((response) => response.status), [303, 200]);
  assert.deepEqual(said(id).toSorted(), ['after a logged failure', 'one', 'two']);
  assert.match(logged.at(-1), /warm-up failed \(no warm-up\)/);
});

test('a warm-up that never ends keeps no press waiting for ever, and the log says so', async (t) => {
  const base = await deckOnAPort(t);
  const id = ask();
  const logged = [];
  holdWrites(new Promise(() => {}), { limitMs: 50, log: (line) => logged.push(line) });

  assert.equal((await reply(base, id, 'pressed')).status, 303);
  assert.deepEqual(said(id), ['pressed']);
  assert.equal(logged.length, 1);
  assert.match(logged[0], /warm-up had not ended after 50 ms/);
});

test("a start's own writes run one to a pass of the loop, though the limit lets them go together", async () => {
  const turn = startTurns(holdWrites(new Promise(() => {}), { limitMs: 20, log: () => {} }));
  let passes = 0;
  let counting = true;
  const count = () => { passes += 1; if (counting) setImmediate(count); };
  const ran = [];
  const writes = ['one', 'two', 'three'].map((name) => turn(name).then(() => ran.push({ name, pass: passes })));
  count();
  await Promise.all(writes);
  counting = false;

  assert.deepEqual(ran.map(({ name }) => name), ['one', 'two', 'three']);
  assert.equal(new Set(ran.map(({ pass }) => pass)).size, 3, JSON.stringify(ran));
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

/** The `changed` notices a page open on `base` has been sent, counted as they come. */
async function aPage(t, base) {
  const heard = { count: 0, stored: [] };
  const request = http.get(`${base}/events`);
  t.after(() => request.destroy());
  const [stream] = await once(request, 'response');
  stream.on('data', (chunk) => {
    heard.count += String(chunk).split('event: changed').length - 1;
    heard.stored.push(listItems().length);
  });
  return heard;
}

test('sixteen posts at once tell a page a few times, not once each (S18)', { timeout: 30_000 }, async (t) => {
  const base = await deckOnAPort(t);
  const page = await aPage(t, base);
  const already = listItems().length;
  const end = aWarmUp(t);
  const read = bodiesRead(16);
  const posts = Array.from({ length: 16 }, (_, n) => tool(base, 'deck_post', { kind: KIND_QUESTION, title: `Burst ${n}`, body: 'A or B', repo: REPO, author: '' }));
  await read;
  end();
  assert.deepEqual((await Promise.all(posts)).map((response) => response.status), Array(16).fill(200));
  while (page.stored.at(-1) !== already + 16) await nextTurn();

  assert.ok(page.count <= 8, `${page.count} notices for 16 posts`);
});

test('a page is told at once with nothing in line, and within the bound while the line never empties (S18)', async () => {
  let told = 0;
  const tell = tellPagesOf(() => (told += 1), { boundMs: 100 });
  tell();
  tell();
  assert.equal(told, 2, 'nobody in line: each change is told in its own pass');

  let end;
  const logged = [];
  holdWrites(new Promise((resolve) => (end = resolve)), { log: (line) => logged.push(line) });
  tell();
  tell();
  while (told === 2) await nextTurn();
  assert.deepEqual(logged, [], 'told while the line still stood, not when its own limit emptied it');
  end();
  await writeTurn();
  assert.equal(told, 3, 'the two held back were one notice');
});

test('the last notice of a line of writes comes after its last write (S18)', async () => {
  let written = 0;
  const told = [];
  const tell = tellPagesOf(() => told.push(written));
  await Promise.all(Array.from({ length: 16 }, () => writeTurn().then(() => { written += 1; tell(); })));

  assert.equal(told.at(-1), 16, `notices after ${told.join(', ')} writes`);
  assert.equal(told[0], 1, 'the first write is told at once');
});

for (const [name, args] of [['deck_wait', { untaken: true, timeout: 1000 }], ['deck_read', {}]]) {
  test(`a ${name} whose session hung up during the warm-up marks nothing delivered`, async (t) => {
    const base = await deckOnAPort(t);
    const id = ask();
    const delivered = () => repliesSince(0, Infinity).replies.find((each) => each.itemId === id).deliveredAt !== undefined;
    addReply(id, 'for a live session');
    const end = aWarmUp(t);
    const read = bodiesRead(1);
    const session = new AbortController();
    const asked = { author: 'pilot', repo: REPO, ...args };
    const gone = tool(base, name, asked, session.signal).catch((err) => err.name);
    await read;
    const before = hungUp;
    session.abort();
    assert.equal(await gone, 'AbortError');
    while (hungUp === before) await nextTurn();
    end();

    await writeTurn();
    await fetch(`${base}/api/health`);
    assert.equal(delivered(), false, 'nobody read the reply');
    assert.equal((await tool(base, name, asked)).status, 200);
    assert.equal(delivered(), true, 'a session that stays is handed it');
  });
}
