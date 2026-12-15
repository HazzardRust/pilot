/**
 * S3 of steps-thread-explorer: the explorer's pass takes the user's question to the pilot (spec 4; architecture
 * section 2, 3): a reply the explorer was handed and has not answered goes with the thread, and the pilot's wait hands it.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';

import { KIND_GATE2, KIND_STEPS, KIND_TICKET, NOT_YET, SIGN_OFF, ownerOf } from '../items.mjs';
import * as storeItems from '../store-items.mjs';
import { fallbackDue } from '../store-runs.mjs';
import { addPilotMessage, addReply, listItems, markDelivered, ownerFilter, postSteps, registerRun, repliesSince } from '../store.mjs';
import { deckOnAPort, postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const REPO = path.join('D:', 'work', 'pilot');
const EXPLORER = 'pilot:pilot-explorer';
const reread = (id) => listItems().find((item) => item.id === id);

/** A landed green ticket and its open steps thread, posted the way the lander posts one. */
const anOpenSteps = () => {
  const ticket = postStored({ kind: KIND_TICKET, title: 'land it', body: shapedTicketBody('land it'), repo: REPO, state: 'green' });
  const at = new Date().toISOString();
  postStored({
    kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo: REPO, ticket: ticket.id, options: [SIGN_OFF, NOT_YET],
    replies: [{ from: 'user', text: SIGN_OFF, repliedAt: at }], resolution: 'landed abc1234', resolvedAt: at,
    landing: { state: 'landed', sha: 'abc1234def' },
  });
  return postSteps({ ticket: ticket.id, repo: REPO, title: 'Human steps', steps: [{ text: 'Set STRIPE_KEY in Vercel.' }] });
};

/** A session's waits: each hands what `kind` has not yet seen past its cursor, and marks it handed, as the deck's wait does. */
const waiter = () => {
  const cursors = {};
  return (kind) => {
    const { replies, seq } = repliesSince(cursors[kind] ?? 0);
    cursors[kind] = seq;
    const handed = replies.filter(ownerFilter(kind));
    markDelivered(handed, kind);
    return handed.map((reply) => reply.text);
  };
};

test('the held reply reaches the pilot\'s wait', (t) => {
  tempDeck(t);
  const waitAs = waiter();
  const { id } = anOpenSteps();
  addReply(id, 'Where is the Vercel env page?');
  assert.deepEqual(waitAs('explorer'), ['Where is the Vercel env page?'], 'the explorer was handed it');
  assert.deepEqual(waitAs('pilot'), [], 'the pilot is not handed it while the explorer holds it');

  assert.deepEqual(storeItems.heldOnPass(reread(id), 'explorer').map((reply) => reply.text), ['Where is the Vercel env page?']);
  addPilotMessage(id, 'Over to you.', EXPLORER, 'pilot');

  const after = reread(id);
  assert.equal(ownerOf(after), 'pilot');
  assert.deepEqual(after.replies.at(-1).carries, [after.replies[0].seq]);
  assert.deepEqual(waitAs('pilot'), ['Where is the Vercel env page?']);
});

/** One `deck_wait` on the deck at `base`, as `pilot wait` sends it: untaken, so no cursor. */
const untakenWait = (base, args) =>
  new Promise((resolve, reject) => {
    const request = http.request(`${base}/api/tool`, { method: 'POST', agent: false, headers: { 'content-type': 'application/json' } }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve(JSON.parse(JSON.parse(body).content[0].text).replies.map((reply) => reply.text)));
    });
    request.on('error', reject);
    request.end(JSON.stringify({ name: 'deck_wait', arguments: { since: 0, timeout: 50, repo: REPO, untaken: true, ...args } }));
  });

test('the held reply reaches the pilot\'s untaken wait, and the fallback stays quiet', async (t) => {
  const base = await deckOnAPort(t);
  registerRun({ repo: REPO, pid: process.pid });
  const { id } = anOpenSteps();
  addReply(id, 'Which Vercel team?');
  markDelivered(reread(id).replies, 'explorer');
  addPilotMessage(id, 'Over to you.', EXPLORER, 'pilot');

  assert.deepEqual(fallbackDue(REPO, Date.now() + 10 * 60_000, () => 0).overdue, [], 'a pilot-owned thread never falls back');
  assert.deepEqual(await untakenWait(base, { author: '', item: id }), ['Which Vercel team?']);
  assert.equal(reread(id).replies[0].deliveredTo, 'pilot', 'taken by the pilot');
});

test('an answered reply is not carried', (t) => {
  tempDeck(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-08T12:00:00Z') }); // a fixed clock: the answer comes after the hand-off, as it does live
  const waitAs = waiter();
  const { id } = anOpenSteps();
  addReply(id, 'Where is the Vercel env page?');
  waitAs('explorer');
  t.mock.timers.tick(1000);
  addPilotMessage(id, 'Project settings, Environment Variables.', EXPLORER);

  assert.deepEqual(storeItems.heldOnPass(reread(id), 'explorer'), []);
  addPilotMessage(id, 'Over to you.', EXPLORER, 'pilot');
  assert.equal(reread(id).replies.at(-1).carries, undefined);
  assert.deepEqual(waitAs('pilot'), []);
});

test('a reply nobody was handed goes with the pass, and a later one is the pilot\'s', (t) => {
  tempDeck(t);
  const waitAs = waiter();
  const { id } = anOpenSteps();
  addReply(id, 'first, never handed');
  assert.deepEqual(storeItems.heldOnPass(reread(id), 'explorer').map((reply) => reply.text), ['first, never handed']);
  addPilotMessage(id, 'Over to you.', EXPLORER, 'pilot');
  assert.deepEqual(waitAs('pilot'), ['first, never handed']);

  addReply(id, 'second');
  assert.equal(reread(id).owner, 'pilot', 'the first reply\'s claim does not take the thread back');
  assert.deepEqual(waitAs('explorer'), []);
  assert.deepEqual(waitAs('pilot'), ['second']);
});

test('a pass to the qa carries only what nobody was handed', (t) => {
  tempDeck(t);
  const waitAs = waiter();
  const walk = postStored({ kind: 'walkthrough', title: 'Try it', body: 'Step one.', repo: REPO, owner: 'pilot' });
  addReply(walk.id, 'read already');
  waitAs('pilot');
  addReply(walk.id, 'in flight');
  assert.deepEqual(storeItems.heldOnPass(reread(walk.id), 'pilot').map((reply) => reply.text), ['in flight']);
});
