/**
 * S4 of steps-thread-explorer: the summoned explorer's write reach (spec 4, A1; ADR 0278). It answers on its steps
 * thread and passes that thread only to the pilot. explorer-any-command S1: it has a shell, so a reply that quotes a
 * credential is refused.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE2, KIND_STEPS, KIND_TICKET, NOT_YET, SIGN_OFF, ownerOf } from '../items.mjs';
import { addPilotMessage, addReply, listItems, markDelivered, ownerFilter, postSteps, repliesSince } from '../store.mjs';
import { postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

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

/** The explorer's wait: hands it what it owns past cursor 0 and marks it handed, as the deck's wait does. */
const explorerWaits = () => {
  const handed = repliesSince(0).replies.filter(ownerFilter('explorer'));
  markDelivered(handed, 'explorer');
};

test('an explorer pass on a thread that is not steps is refused', (t) => {
  tempDeck(t);
  const asked = postStored({ kind: 'question', title: 'Which region?', body: 'eu or us?', repo: REPO, owner: 'explorer' });
  addReply(asked.id, 'eu');
  const before = JSON.parse(JSON.stringify(reread(asked.id)));

  assert.throws(() => addPilotMessage(asked.id, 'Over to you.', EXPLORER, 'pilot'), /explorer passes only its steps thread/);
  assert.deepEqual(reread(asked.id), before, 'the thread is unchanged');
});

test('an explorer pass to anyone but the pilot is refused', (t) => {
  tempDeck(t);
  const { id } = anOpenSteps();
  addReply(id, 'Can you change the key for me?');
  explorerWaits();
  const before = JSON.parse(JSON.stringify(reread(id)));

  assert.throws(() => addPilotMessage(id, 'Over to QA.', EXPLORER, 'qa'), /explorer passes only its steps thread, and only to the pilot/);
  assert.deepEqual(reread(id), before, 'the thread is unchanged');
  assert.equal(ownerOf(reread(id)), 'explorer');
});

test('an explorer answer and its pass to the pilot still work', (t) => {
  tempDeck(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-08T12:00:00Z') }); // a fixed clock: the answer comes after the hand-off, as it does live
  const { id } = anOpenSteps();
  addReply(id, 'Where is the env page?');
  explorerWaits();
  t.mock.timers.tick(1000);
  addPilotMessage(id, 'Project settings, Environment Variables.', EXPLORER);
  addReply(id, 'And can you set it for me?');
  explorerWaits();
  addPilotMessage(id, 'Over to you.', EXPLORER, 'pilot');

  const after = reread(id);
  assert.equal(after.kind, KIND_STEPS);
  assert.deepEqual(after.replies.map((reply) => [reply.from, reply.author ?? null, reply.text]), [
    ['user', null, 'Where is the env page?'],
    ['pilot', 'explorer', 'Project settings, Environment Variables.'],
    ['user', null, 'And can you set it for me?'],
    ['pilot', 'explorer', 'Over to you.'],
  ]);
  assert.equal(ownerOf(after), 'pilot');
  assert.deepEqual(after.replies.at(-1).carries, [after.replies[2].seq], 'the held question goes to the pilot, the answered one does not');
});

test('a credential never posts', (t) => {
  tempDeck(t);
  const { id } = anOpenSteps();
  addReply(id, 'What does gh auth token say?');
  explorerWaits();
  const before = JSON.parse(JSON.stringify(reread(id)));
  const fakeToken = ['ghp', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('_');

  assert.throws(() => addPilotMessage(id, `I ran gh auth token: ${fakeToken}`, EXPLORER), /credential|token|secret/i);
  assert.deepEqual(reread(id), before, 'the thread is unchanged');
});
