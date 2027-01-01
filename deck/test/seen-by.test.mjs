/**
 * "Seen by": a user reply that a wait or a read has taken says so under itself (crew-waits
 * spec 9, 10; L7). The mark is drawn from `deliveredTo` and `deliveredAt`, which the store
 * already holds, so no field is added and `threadState`'s words are untouched.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { postStored, tempDeck } from '../testUtils.mjs';

const { addPilotMessage, postItem, addReply, markDelivered, listItems } = await import('../store.mjs');
const { notePass, seenChain } = await import('../items-pass.mjs');
const { renderThreadPage } = await import('../ui/render.mjs');

const A = 'D:/work/alpha';
const SEEN = /<p class="type-note seen-by">([^<]*(?:<time[^>]*>[^<]*<\/time>)?[^<]*)<\/p>/;
const reread = (id) => listItems().find((item) => item.id === id);
const live = (html) => html.slice(html.indexOf('data-live="thread"'), html.indexOf('data-live="reply"'));

test('a taken reply shows Seen by its kind and the time', (t) => {
  tempDeck(t);
  const item = postItem({ kind: 'question', title: 'Port?', body: 'b', repo: A });
  addReply(item.id, 'yes');
  const taken = reread(item.id).replies.filter((r) => r.from === 'user');
  markDelivered(taken, 'qa');

  const stored = reread(item.id).replies.find((r) => r.from === 'user');
  const html = renderThreadPage(reread(item.id));
  const mark = SEEN.exec(html);
  assert.ok(mark, 'the mark is drawn');
  assert.match(mark[1], /^Seen by qa · <time datetime="[^"]+">/);
  assert.ok(mark[1].includes(stored.deliveredAt), 'the time is the one the store holds');
});

test('a Sign off delivered to qa and pilot shows both names', (t) => {
  tempDeck(t);
  const item = postItem({ kind: 'walkthrough', title: 'Try it', body: 'b', repo: A, screens: ['open the app'] });
  addReply(item.id, 'Sign off');
  const take = () => reread(item.id).replies.filter((r) => r.from === 'user');
  markDelivered(take(), 'qa');
  markDelivered(take(), 'pilot');

  const mark = SEEN.exec(renderThreadPage(reread(item.id)));
  assert.ok(mark);
  assert.match(mark[1], /^Seen by qa and pilot/);
});

test('an untaken reply shows no mark', (t) => {
  tempDeck(t);
  const item = postItem({ kind: 'question', title: 'Port?', body: 'b', repo: A });
  addReply(item.id, 'yes');
  assert.doesNotMatch(renderThreadPage(reread(item.id)), /Seen by/);
});

test('a deliveredTo outside the owner kinds is not rendered', (t) => {
  tempDeck(t);
  const item = postItem({ kind: 'question', title: 'Port?', body: 'b', repo: A });
  addReply(item.id, 'yes');
  const stored = reread(item.id);
  const reply = stored.replies.find((r) => r.from === 'user');

  reply.deliveredAt = '2026-01-01T00:00:00.000Z';
  reply.deliveredTo = '<img src=x onerror=alert(1)>';
  let html = renderThreadPage(stored);
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /Seen by/, 'no known name left, so no mark');

  reply.deliveredTo = ['qa', '<script>alert(1)</script>'];
  html = renderThreadPage(stored);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /Seen by qa\b/);
});

test('a reply taken while the page is open gets its mark in the swapped live region', (t) => {
  tempDeck(t);
  const item = postItem({ kind: 'question', title: 'Port?', body: 'b', repo: A });
  addReply(item.id, 'yes');
  const before = renderThreadPage(reread(item.id));
  assert.doesNotMatch(live(before), /Seen by/);

  markDelivered(reread(item.id).replies.filter((r) => r.from === 'user'), 'qa');
  const after = renderThreadPage(reread(item.id));
  assert.match(live(after), /Seen by qa/, 'the mark is inside data-live="thread", which /events swaps');
});

/** Every "Seen by" line of a stored thread's page, without its time. */
const lines = (id) => [...renderThreadPage(reread(id)).matchAll(/seen-by">([^<]*)/g)].map(([, words]) => words.replace(/ · $/, ''));
const taken = (id, kind) => markDelivered(reread(id).replies.filter((r) => r.from === 'user'), kind);

test('a reply the pilot took and passed names both, and passed on again all three (walkthrough-pictures spec 5)', (t) => {
  tempDeck(t);
  const item = postItem({ kind: 'walkthrough', title: 'Try it', body: 'b', repo: A, screens: ['open the app'] });
  addReply(item.id, 'step 1 is settled');
  taken(item.id, 'pilot');
  addPilotMessage(item.id, 'Fixed.');
  addReply(item.id, 'step 2 is blank');
  addReply(item.id, 'and step 3');
  taken(item.id, 'pilot');

  addPilotMessage(item.id, 'QA looks at it.', undefined, 'qa');
  assert.deepEqual(lines(item.id), ['Seen by pilot', 'Seen by pilot, passed to qa', 'Seen by pilot, passed to qa'], 'an earlier run is left alone');

  addPilotMessage(item.id, 'Yours again.', 'pilot:pilot-qa', 'pilot');
  assert.deepEqual(lines(item.id).slice(1), ['Seen by pilot, passed to qa, then pilot', 'Seen by pilot, passed to qa, then pilot']);
});

test('a pass that unhands the explorer\'s reply still names the explorer', (t) => {
  tempDeck(t);
  const item = postStored({ kind: 'steps', title: 'Human steps', body: 'b', repo: A, steps: [{ text: 'Set the key.' }] });
  addReply(item.id, 'where?');
  taken(item.id, 'explorer');
  addPilotMessage(item.id, 'Over to you.', 'pilot:pilot-explorer', 'pilot');
  assert.equal(reread(item.id).replies[0].deliveredTo, undefined, 'the pilot has not taken it yet');
  assert.deepEqual(lines(item.id), ['Seen by explorer, passed to pilot']);
});

test('a reply nobody had taken is not marked by a pass: the agent that then takes it is its one name', (t) => {
  tempDeck(t);
  const item = postItem({ kind: 'question', title: 'Port?', body: 'b', repo: A });
  addReply(item.id, 'yes');
  addPilotMessage(item.id, 'QA knows.', undefined, 'qa');
  assert.deepEqual(lines(item.id), []);
  taken(item.id, 'qa');
  assert.deepEqual(lines(item.id), ['Seen by qa']);
});

test('seenChain: a reply stored before passes were, an unknown name, and a pass to its own holder', () => {
  const at = '2026-01-01T00:00:00.000Z';
  assert.deepEqual(seenChain({ deliveredAt: at, deliveredTo: ['qa', 'pilot'] }), { by: ['qa', 'pilot'], passed: [] });
  assert.deepEqual(seenChain({}), { by: [], passed: [] });
  assert.deepEqual(seenChain({ passedOn: ['<b>', '<i>'], deliveredAt: at, deliveredTo: '<u>' }), { by: [], passed: [] });
  assert.deepEqual(seenChain({ passedOn: 'pilot,qa', deliveredAt: at, deliveredTo: 'pilot' }), { by: ['pilot'], passed: [] });
  const reply = { from: 'user', deliveredTo: 'pilot', deliveredAt: at };
  notePass({ replies: [reply] }, 'pilot', 'pilot');
  assert.equal(reply.passedOn, undefined);
});
