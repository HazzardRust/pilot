/**
 * Thread-transfer S2, spec 3 and 6 (architecture §2, §3, §5 L6).
 *
 * A reply carried by a pass is the new owner's from the pass, not from the moment it was
 * typed: its pick-up clock starts at the pass, so a quiet receiver is given the full
 * 30 s and the pilot hears the reply after it, never at once. Each test takes its own
 * store, and the stored times are moved by editing the store file, as `fallback.test.mjs` does.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { storeText } from '../store-text.mjs';
import { tempDeck } from '../testUtils.mjs';

const { addPilotMessage, addReply, fallbackDue, listItems, postItem, storeDir, storeFile } = await import('../store.mjs');
const { messagesOf } = await import('../items.mjs');
const { passedAt } = await import('../items-pass.mjs');

const ALPHA = path.join(os.tmpdir(), 'work', 'alpha');
const SECOND = 1_000;
const MINUTE = 60_000;
const PICK_UP = 30 * SECOND;
const ANALYST = 'opportunity-analyst';

const stored = (id) => listItems().find((item) => item.id === id);
const never = () => 0; // the receiver has been quiet for good

/** An open question the pilot owns, the user's reply typed `before` ms ahead of the pass, then the pass. */
function passedQuestion({ before = 0 } = {}) {
  const asked = postItem({ kind: 'question', title: 'Which?', body: 'A or B', repo: ALPHA, author: '' });
  addReply(asked.id, 'answer for the analyst');
  addPilotMessage(asked.id, 'Passing this to you.', '', ANALYST);
  const file = storeFile();
  const deck = JSON.parse(storeText(storeDir()));
  const item = deck.items.find((candidate) => candidate.id === asked.id);
  const reply = item.replies.find((message) => message.from === 'user');
  const pass = item.replies.find((message) => Array.isArray(message.carries));
  reply.repliedAt = new Date(Date.parse(pass.repliedAt) - before).toISOString();
  fs.writeFileSync(file, JSON.stringify(deck));
  return { id: asked.id, seq: reply.seq, passAt: Date.parse(pass.repliedAt) };
}

test('a passed thread with an unclaimed reply falls back to the pilot', (t) => {
  tempDeck(t);
  const { id } = passedQuestion();
  addReply(id, 'typed after the pass'); // not carried: its own clock runs from when it was typed
  const later = stored(id).replies.at(-1);
  const typedAt = Date.parse(later.repliedAt);
  assert.deepEqual(fallbackDue(ALPHA, typedAt + PICK_UP - SECOND, never).overdue.map((reply) => reply.seq).includes(later.seq), false);
  const { overdue } = fallbackDue(ALPHA, typedAt + 60 * MINUTE, never);
  assert.equal(overdue.map((reply) => reply.seq).includes(later.seq), true);
});

test("a carried reply's pick-up clock starts at the pass", (t) => {
  tempDeck(t);
  const { seq, passAt } = passedQuestion({ before: 10 * MINUTE });
  assert.deepEqual(fallbackDue(ALPHA, passAt + PICK_UP - SECOND, never).overdue, [], 'not at once, not before the pass has had 30 s');
  assert.deepEqual(fallbackDue(ALPHA, passAt + PICK_UP, never).overdue.map((reply) => reply.seq), [seq]);
});

test('passedAt reads only the carrying pass', (t) => {
  tempDeck(t);
  const { id, seq } = passedQuestion();
  addReply(id, 'typed after the pass'); // claimed by no pass
  const item = stored(id);
  const messages = messagesOf(item);
  const laterIndex = messages.findIndex((message) => message.text === 'typed after the pass');
  assert.equal(passedAt(item, laterIndex), undefined, 'an uncarried reply');

  const firstPass = messages.find((message) => Array.isArray(message.carries));
  const carriedIndex = messages.findIndex((message) => message.seq === seq);
  assert.equal(passedAt(item, carriedIndex), firstPass.repliedAt);

  // A reply carried twice: the receiver passes it on before picking it up.
  addPilotMessage(id, 'On again.', 'pilot:pilot-opportunity-analyst', 'pilot');
  const again = messagesOf(stored(id));
  const second = again.find((message) => message.text === 'On again.');
  const recarried = again.findIndex((message) => message.text === 'answer for the analyst');
  assert.equal(passedAt(stored(id), recarried), second.repliedAt, 'the later pass');
});
