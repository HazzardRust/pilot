/**
 * rune-memory S1: `screen=threads`, every open thread sent ahead of a press, in parts (spec 1, 2; L2-L5).
 *
 * Every test takes its own store directory; nothing here touches port 4321 or the real store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { bearer } from '../../hooks/lib/deck-secret.js';
import { deckOnAPort, tempDeck } from '../testUtils.mjs';

const { addReply, listItems, postItem, resolveItem } = await import('../store.mjs');
const { readDeck } = await import('../view/reads.mjs');
const { threadsAhead } = await import('../view/threads.mjs');
const { viewOf } = await import('../view/index.mjs');
const { threadWalk } = await import('../ui/render-pages.mjs');

const ALPHA = path.resolve('D:/work/alpha');
const BETA = path.resolve('D:/work/beta');
const ask = (title, repo = ALPHA) => postItem({ kind: 'question', title, body: `${title}?`, repo, author: '' }).id;

/** A window's whole load, one thread a part, as the fetcher asks for it; `between` runs after each part. */
function loadSince(since, between = () => {}) {
  const got = { threads: {}, navs: {}, parts: 0 };
  for (let from = 0; from !== null; ) {
    const part = threadsAhead(readDeck(), { since, from: String(from) }, 0);
    got.mark ??= part.mark; // the first part's: as the load began
    got.parts += 1;
    Object.assign(got.threads, part.threads);
    Object.assign(got.navs, part.navs);
    got.open = part.open;
    from = part.next;
    between(got.parts);
  }
  return { ...got, ids: Object.keys(got.threads) };
}

/** What a window holds after `load`, as `Held::land` puts it together. */
function landed(held, { threads, navs, open }) {
  const all = { ...held, ...threads };
  for (const [id, nav] of Object.entries(navs)) all[id] = { ...all[id], thread: { ...all[id].thread, nav } };
  return Object.fromEntries(open.map((id) => [id, all[id]]));
}

/** What `screen=thread` answers for every open thread now, as JSON carries it. */
const answers = () => {
  const reads = readDeck();
  return Object.fromEntries(reads.items.filter((item) => !item.resolvedAt).map(({ id }) => {
    const { thread, reply } = viewOf(reads, { screen: 'thread', id }).regions;
    return [id, JSON.parse(JSON.stringify({ thread, reply }))];
  }));
};
const plain = (value) => JSON.parse(JSON.stringify(value));

test('one reply re-sends one thread, whichever the thread, and every held thread stays the daemon\'s own', (t) => {
  tempDeck(t);
  const ids = ['one', 'two', 'three', 'four'].map((title) => ask(title));
  ask('elsewhere', BETA);
  postItem({ kind: 'ticket', title: 'A ticket', body: '> go\n\n1. It is done. *The test shows it.*\n\nThread itm_d2f9ed260436.', repo: ALPHA, author: '' });
  const first = loadSince('');
  assert.equal(first.ids.length, 6, 'an unknown mark gets every open thread');
  assert.equal(first.parts, 6, 'one thread a part once the budget is spent');
  assert.deepEqual(loadSince(first.mark).ids, [], 'nothing changed, nothing sent');
  assert.deepEqual(plain(landed({}, first)), answers());

  let held = landed({}, first);
  let { mark } = first;
  for (const id of ids) {
    addReply(id, 'yes');
    const load = loadSince(mark);
    assert.deepEqual(load.ids, [id], 'the thread replied on, and no other');
    assert.ok(Object.keys(load.navs).length > 0, 'the arrows the reply moved come alone');
    held = landed(held, load);
    mark = load.mark;
    // The arrows are the daemon's own for every open thread, though the reply moved the walk.
    assert.deepEqual(plain(held), answers());
  }

  const opened = ask('five');
  const opening = loadSince(mark);
  assert.deepEqual(opening.ids, [opened], 'the thread that opened, whole');
  assert.ok(ids.every((id) => id in opening.navs), 'and the X/N of each other one on its deck');
  held = landed(held, opening);
  assert.deepEqual(plain(held), answers());

  resolveItem(opened, 'Done.');
  const closing = loadSince(opening.mark);
  assert.deepEqual(closing.ids, [], 'a close re-sends no words');
  assert.ok(ids.every((id) => id in closing.navs));
  assert.equal(closing.open.includes(opened), false, 'a closed thread is no longer open');
  assert.deepEqual(plain(landed(held, closing)), answers());
  assert.equal(loadSince('gone.7').ids.length, 6, 'a mark of another worker gets every thread');
});

test('a slow set-up leaves a part its time for threads', (t) => {
  tempDeck(t);
  const ids = ['one', 'two', 'three'].map((title) => ask(title));
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const reads = readDeck();
  const { runs } = reads;
  // The runs are first read for the tab strip, which is set-up: it takes a busy machine's second, and the threads none.
  Object.defineProperty(reads, 'runs', { get: () => ((now = 1000), runs) });
  const part = threadsAhead(reads, {});
  assert.equal(now, 1000, 'the set-up was timed');
  assert.deepEqual(Object.keys(part.threads), ids);
  assert.equal(part.next, null);
});

test('a change reaches two windows with different marks, one of them past the thread when the other finds it', (t) => {
  tempDeck(t);
  const [, late] = [ask('early'), ask('late')];
  const one = loadSince('');
  const two = loadSince(one.mark);
  assert.notEqual(one.mark, two.mark);

  const part = (from) => threadsAhead(readDeck(), { since: one.mark, from: String(from) }, 0);
  const begun = part(0); // the first window is before `late` when the second one's whole load passes it
  const passed = loadSince(two.mark);
  addReply(late, 'yes');

  assert.deepEqual(Object.keys(part(begun.next).threads), [late], 'the first window finds the reply');
  assert.deepEqual(loadSince(passed.mark).ids, [late], 'and the second one still gets it');
});

test('a thread posted or closed while the threads load loses none', (t) => {
  tempDeck(t);
  const [first, second, third] = [ask('first'), ask('second'), ask('third')];
  let posted;
  const load = loadSince('', (n) => {
    if (n !== 1) return;
    resolveItem(first, 'Done.');
    posted = ask('posted');
  });
  assert.deepEqual(load.open, [second, third, posted]);
  for (const id of load.open) assert.ok(id in load.threads, 'every open thread is held');
});

test('loading marks nothing read', async (t) => {
  const base = await deckOnAPort(t);
  const noticed = ask('closed with a notice');
  ask('open');
  resolveItem(noticed, 'Went with 4400.');
  const notices = () => listItems().filter((item) => item.notice === true).map((item) => item.id);
  assert.deepEqual(notices(), [noticed]);

  const answer = await fetch(`${base}/api/view?screen=threads&since=&from=0`, { headers: bearer() });
  const part = await answer.json();

  assert.equal(answer.status, 200);
  assert.equal(part.next, null);
  assert.equal(Object.keys(part.threads).length, 1, 'the open thread alone');
  assert.deepEqual(notices(), [noticed], 'the notice is still there');
});

test('an open thread outside the arrows\' list steps to the first of it, and the list is not built again', () => {
  const [ticket, first, second] = ['ticket', 'question', 'question'].map((kind, n) => ({ id: `itm_${n}`, kind, title: `${n}`, replies: [] }));
  const closed = { ...second, id: 'itm_3', postedAt: '2026-12-01T00:00:00.000Z', resolvedAt: '2026-12-02T00:00:00.000Z' };
  const unread = new Proxy([], { get: () => assert.fail('the deck was walked again') });
  const everyDeck = () => true;
  const open = [first, second];
  assert.deepEqual(threadWalk(ticket, unread, false, everyDeck, open), { prev: undefined, next: first, at: -1, list: open });
  assert.deepEqual(threadWalk(ticket, [ticket, first, second, closed], true, everyDeck, open), { prev: undefined, next: first, at: -1, list: [first, second, closed] });
});
