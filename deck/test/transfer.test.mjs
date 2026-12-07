/**
 * Thread-transfer S1, spec 1, 2, 7, 9; A1, A2.
 *
 * A question or a report passes to any owner kind but the teacher (A1): the pilot hands
 * a question to the opportunity analyst, which answers there, and the user's next reply
 * wakes the analyst alone. A gate, a walkthrough, a signoff, a handoff or a lesson passes
 * no further than pilot and qa (A2), and a writer that neither owns the thread nor is the
 * pilot is refused with the owner's name.
 *
 * Every test takes its own store directory and its own ephemeral port. Nothing here may
 * touch the real store or port 4321: this machine runs a real deck.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deckOnAPort, tempDeck } from '../testUtils.mjs';

const { currentSeq, listItems, postItem, registerRun } = await import('../store.mjs');
const { PASS_KINDS, messagesOf, ownerOf } = await import('../items.mjs');
const { passRefusal } = await import('../items-pass.mjs');

const ALPHA = 'D:/work/alpha';
const ANALYST = 'pilot:pilot-opportunity-analyst';

const stored = (id) => listItems().find((item) => item.id === id);
const saidIn = (payload) => payload.replies.map((reply) => reply.text);
const question = () => postItem({ kind: 'question', title: 'Which?', body: 'A or B', repo: ALPHA, author: '' });

const callApi = (base, name, args) =>
  fetch(`${base}/api/tool`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, arguments: args }),
  });

const send = (base, id, text) =>
  fetch(`${base}/reply`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    body: new URLSearchParams({ id, text, choice: '' }),
    redirect: 'manual',
  });

const waitAs = async (base, author, since, timeout) =>
  JSON.parse((await (await callApi(base, 'deck_wait', { since, timeout, repo: ALPHA, author })).json()).content[0].text);

test('the pilot passes a question to the opportunity analyst, whose reply is accepted', async (t) => {
  const base = await deckOnAPort(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const asked = question();
  assert.equal(passRefusal(stored(asked.id), 'pilot', 'opportunity-analyst'), null);

  const passed = await callApi(base, 'deck_reply', { id: asked.id, text: 'the analyst answers this', to: 'opportunity-analyst', author: '' });
  assert.equal(passed.status, 200, await passed.clone().text());
  assert.equal(ownerOf(stored(asked.id)), 'opportunity-analyst');

  const answered = await callApi(base, 'deck_reply', { id: asked.id, text: 'B, because it ships sooner', author: ANALYST });
  assert.equal(answered.status, 200, await answered.clone().text());
  assert.deepEqual(
    messagesOf(stored(asked.id)).map((message) => [message.author, message.text]),
    [['pilot', 'the analyst answers this'], ['opportunity-analyst', 'B, because it ships sooner']],
  );
});

test("a non-owner's pass is refused", (t) => {
  tempDeck(t);
  const asked = question();

  const refusal = passRefusal(stored(asked.id), 'architect', 'qa');
  assert.match(refusal, /owned by pilot; send your point to pilot/);
});

test('a user reply after the pass wakes the new owner only', async (t) => {
  const base = await deckOnAPort(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const asked = question();
  assert.equal(passRefusal(stored(asked.id), 'pilot', 'opportunity-analyst'), null);
  const passed = await callApi(base, 'deck_reply', { id: asked.id, text: 'over to the analyst', to: 'opportunity-analyst', author: '' });
  assert.equal(passed.status, 200, await passed.clone().text());

  const since = currentSeq();
  const analyst = waitAs(base, ANALYST, since, 30_000);
  const pilot = waitAs(base, '', since, 1_500);
  assert.equal((await send(base, asked.id, 'go with B')).status, 303);

  assert.deepEqual(saidIn(await analyst), ['go with B']);
  assert.deepEqual(saidIn(await pilot), [], 'the old owner is not woken');
});

test('a gate or walkthrough does not pass beyond pilot and qa', () => {
  for (const kind of ['gate2', 'walkthrough', 'signoff', 'handoff', 'lesson']) {
    const item = { id: `itm_${kind}`, kind, owner: 'pilot' };
    assert.match(passRefusal(item, 'pilot', 'opportunity-analyst') ?? '', /only a question or a report passes beyond pilot, qa/, kind);
  }
  assert.equal(passRefusal({ id: 'itm_walk', kind: 'walkthrough', owner: 'qa' }, 'qa', 'pilot'), null);
});

test('the teacher is no receiver', () => {
  assert.equal(PASS_KINDS.includes('teacher'), false);
  assert.match(passRefusal({ id: 'itm_q', kind: 'question', owner: 'pilot' }, 'pilot', 'teacher'), /cannot pass to "teacher"/);
});

test('a fallen-back architect thread can be passed back to the architect', () => {
  assert.ok(PASS_KINDS.includes('architect'));
  assert.equal(passRefusal({ id: 'itm_q', kind: 'question', owner: 'pilot' }, 'pilot', 'architect'), null);
});
