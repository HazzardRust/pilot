/**
 * The agent a thread defaults to (itm_99a2bf82efd9): set at post, read by the same rule on an older thread, named by
 * the fallback and by a fresh start, and locking nothing. Each test takes its own store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { storeText } from '../store-text.mjs';
import { tempDeck } from '../testUtils.mjs';

const { listItems, postItem, storeDir, storeFile } = await import('../store.mjs');
const { ownerOf } = await import('../items.mjs');
const { agentsToStart, defaultAgentOf, fallbackNote } = await import('../items-pass.mjs');
const { callTool } = await import('../server.mjs');
const { forgetAgents, noteActive, seenLive } = await import('../agents.mjs');
const { recordAnswer } = await import('../record-answer.mjs');

const ALPHA = path.join(os.tmpdir(), 'work', 'alpha');
const QA = 'pilot:pilot-qa';
const TICKET_BODY = '> do it\n\n1. It works. *A test.*\n\nThread: itm_0123456789ab.';

const stored = (id) => listItems().find((item) => item.id === id);
const agentOf = (item) => defaultAgentOf(stored(item.id), listItems());
const ticket = () => postItem({ kind: 'ticket', title: 'T', body: TICKET_BODY, repo: ALPHA, author: '' });
const question = (extra = {}) => postItem({ kind: 'question', title: 'Which?', body: 'A or B', repo: ALPHA, author: '', ...extra });
const walkthrough = (extra = {}) => postItem({ kind: 'walkthrough', title: 'Try it', body: 'Open the page.', repo: ALPHA, author: '', ...extra });

/** Rewrite the stored deck, as an older version left it or as time moved it. */
function rewrite(change) {
  const deck = JSON.parse(storeText(storeDir()));
  change(deck.items);
  fs.writeFileSync(storeFile(), JSON.stringify(deck));
}

test('a thread keeps the default agent it was posted with', (t) => {
  tempDeck(t);
  const planning = ticket();
  const asked = question({ ticket: planning.id });
  assert.equal(agentOf(asked), 'architect');
  assert.equal(agentOf(walkthrough({ ticket: planning.id })), 'qa');
  assert.equal(agentOf(question({ author: 'pilot:pilot-auditor' })), 'auditor');
  assert.equal(agentOf(question({ defaultAgent: 'qa' })), 'qa', 'the poster names it');
  assert.equal(agentOf(planning), 'pilot');

  rewrite((items) => { items.find(({ id }) => id === planning.id).state = 'yellow'; });
  assert.equal(agentOf(asked), 'architect', 'kept once the ticket has moved on');
  assert.equal(agentOf(question({ ticket: planning.id })), 'pilot', 'a question on a ticket past planning is its author\'s');

  assert.throws(() => walkthrough({ defaultAgent: 'architect' }), /defaultAgent must be .*: pilot, qa/, 'one that could never hold it');
  assert.throws(() => question({ defaultAgent: 'nobody' }), { name: 'DeckRefusal' });
});

test('a stored thread with no default agent reads the same rule', (t) => {
  tempDeck(t);
  const planning = ticket();
  const threads = [walkthrough({ ticket: planning.id }), question({ ticket: planning.id }), question({ author: QA }), question()];
  rewrite((items) => items.forEach((item) => delete item.defaultAgent));
  assert.equal(stored(threads[0].id).defaultAgent, undefined);
  assert.deepEqual(threads.map(agentOf), ['qa', 'architect', 'qa', 'pilot']);
});

test('a thread with no ticket stays as it is', (t) => {
  tempDeck(t);
  const setUp = walkthrough();
  assert.equal(agentOf(setUp), 'pilot');
  assert.equal(ownerOf(stored(setUp.id)), 'pilot');
  assert.deepEqual(agentsToStart(listItems(), ALPHA, () => false), []);
});

test('the default locks nothing', (t) => {
  tempDeck(t);
  const walk = walkthrough({ author: QA, ticket: ticket().id });
  const pass = (author, to) => callTool('deck_reply', { id: walk.id, text: 'yours', author, to });
  pass('pilot:pilot', 'pilot');
  assert.equal(ownerOf(stored(walk.id)), 'pilot');
  pass('pilot:pilot', 'qa');
  assert.equal(ownerOf(stored(walk.id)), 'qa');
  assert.equal(agentOf(walk), 'qa');
  assert.throws(() => pass('pilot:pilot', 'architect'), /only a question or a report passes/);
});

test('an unpicked reply names the agent and the thread', () => {
  const walk = { itemId: 'itm_0123456789ab', kind: 'walkthrough', owner: 'qa' };
  for (const unheard of [true, false]) {
    const note = fallbackNote(walk, unheard);
    assert.match(note, /pilot:pilot-qa/);
    assert.match(note, /itm_0123456789ab/);
    assert.match(note, /to: "qa"/);
  }
  const lesson = fallbackNote({ ...walk, kind: 'lesson', owner: 'teacher' }, false);
  assert.match(lesson, /pilot:pilot-teacher/);
  assert.doesNotMatch(lesson, /to: "teacher"/, 'a thread never passes to the teacher');
  assert.doesNotMatch(fallbackNote({ ...walk, kind: 'steps', owner: 'explorer' }, false), /pilot:pilot-explorer/, 'the deck starts a steps thread\'s explorer');
});

test('a fresh pilot is told which agent to start', (t) => {
  tempDeck(t);
  forgetAgents();
  t.after(forgetAgents);
  const planning = ticket();
  const byPilot = walkthrough({ ticket: planning.id });
  const byQa = walkthrough({ ticket: planning.id, author: QA });
  question();
  const starts = () => recordAnswer(new URLSearchParams({ repo: ALPHA })).starts;
  const rows = starts().sort((a, b) => Number(b.pass) - Number(a.pass));
  assert.deepEqual(rows, [{ id: byPilot.id, agent: 'qa', pass: true }, { id: byQa.id, agent: 'qa', pass: false }]);

  noteActive({ cwd: ALPHA, kind: 'qa' }, Date.now() - 10 * 60_000);
  assert.equal(starts().length, 2, 'a QA last seen ten minutes ago is not live');
  noteActive({ cwd: ALPHA, kind: 'qa' });
  assert.equal(seenLive(ALPHA, 'qa'), true);
  assert.deepEqual(starts(), [], 'a live QA needs no start');
});
