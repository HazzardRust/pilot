/**
 * standing-lander S6 (spec 5; L5, L8): the pilot hears two things from a landing, landed and needs attention. The
 * lander has no `SendMessage`, so its `Needs attention:` reply on the gate2 is the one lander line that takes a `seq`
 * and wakes the pilot; its `Resolving`, and the same words from any other author, wake no one. Every test takes its own store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { KIND_GATE2, KIND_QUESTION, SIGN_OFF, handsTo } from '../items.mjs';
import { callTool } from '../server-tools.mjs';
import { addReply, listItems, postItem, settleLanding } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';

const ATTENTION = 'Needs attention: itm_0123456789ab deck/a.mjs:12, keep the retry or drop it; default keep, because main added a caller';

function aSignedGate2(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-attention-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, '.git'));
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, author: 'qa', ...withTicket({ pr: '#1', sha: 'abc1234' }, repo, 'yellow') });
  addReply(gate.id, SIGN_OFF);
  return gate;
}

const linesAfter = (id, count) => listItems().find((item) => item.id === id).replies.slice(count);
const replyCount = (id) => listItems().find((item) => item.id === id).replies.length;
const reply = (id, text, author) => callTool('deck_reply', { id, text, author }, { spawn: () => assert.fail('nothing is spawned'), env: {} });

test('needs attention wakes the pilot once', (t) => {
  tempDeck(t);
  const gate = aSignedGate2(t);
  settleLanding(gate.id, { ok: false, line: 'NOT landed: npm test failed', code: 1 });

  const before = replyCount(gate.id);
  reply(gate.id, 'Resolving', 'pilot:pilot-lander');
  reply(gate.id, ATTENTION, 'pilot:pilot-lander');
  const [resolving, attention] = linesAfter(gate.id, before);

  assert.equal(resolving.seq, undefined, 'Resolving wakes no one');
  assert.equal(handsTo(resolving, 'pilot'), false);
  assert.equal(attention.text, ATTENTION);
  assert.equal(Number.isInteger(attention.seq), true, 'Needs attention takes a seq');
  assert.equal(handsTo(attention, 'pilot'), true, 'and is handed to the pilot');
  assert.equal(attention.author, 'lander', 'under the lander byline');
});

test("the pilot's own Needs attention wakes no one", (t) => {
  tempDeck(t);
  const gate = aSignedGate2(t);
  // A short landing's deck line is what lets the pilot write on a gate2 QA owns.
  settleLanding(gate.id, { ok: false, line: 'NOT landed: npm test failed', code: 1 });

  const before = replyCount(gate.id);
  reply(gate.id, ATTENTION, 'pilot');
  const [line] = linesAfter(gate.id, before);

  assert.equal(line.seq, undefined, 'no session is woken by its own words');
  assert.equal(handsTo(line, 'pilot'), false);
});

test("a lander's Needs attention off a signed gate2 wakes no one", (t) => {
  tempDeck(t);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-attention-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, '.git'));
  const unsigned = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, author: 'qa', ...withTicket({ pr: '#2', sha: 'abc1235' }, repo, 'yellow') });
  const question = postItem({ kind: KIND_QUESTION, title: 'Which?', body: 'A or B?', repo });

  for (const item of [unsigned, question]) {
    const before = replyCount(item.id);
    assert.throws(() => reply(item.id, ATTENTION, 'pilot:pilot-lander'), { name: 'DeckRefusal' }, `${item.kind}: refused`);
    assert.equal(replyCount(item.id), before, `${item.kind}: nothing stored`);
  }
});

test('a lander line that only mentions needs attention takes no seq', (t) => {
  tempDeck(t);
  const gate = aSignedGate2(t);

  const before = replyCount(gate.id);
  reply(gate.id, `Resolving; ${ATTENTION}`, 'pilot:pilot-lander');
  const [line] = linesAfter(gate.id, before);

  assert.equal(line.seq, undefined, 'only a reply that starts with the words');
});
