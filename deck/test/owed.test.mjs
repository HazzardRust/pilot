/**
 * yellow-lane S7, spec 11; L6, A2, A3.
 *
 * An owed thread is an open chat or user thread of the directory whose last message is the
 * user's (unanswered), or whose last message is a pilot reply sent with `promise: true`
 * (promised). `owedThreadsOf` is pure; `GET /api/record` serves it as `owed`. The promise is
 * the stored flag and never a phrase in the text (A2). A promised `line` is the pilot's message on one
 * line, clipped to 120 characters (A3); a user's line is quoted as saved up to 1200 (resume-handed-needs L4),
 * and a reply delivered to a pilot session that ended unanswered is `held` (L2).
 *
 * Every test takes its own store and port; nothing here touches 4321.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { deckOnAPort, postStored, tempDeck } from '../testUtils.mjs';

const { owedThreadsOf } = await import('../owed.mjs');
const { listItems } = await import('../store.mjs');
const { callTool } = await import('../server.mjs');

const REPO = path.resolve('D:/work/owed');
const OTHER = path.resolve('D:/work/elsewhere');
const AT = '2026-10-14T10:00:00.000Z';

const user = (text, more = {}) => ({ from: 'user', text, repliedAt: AT, seq: 1, ...more });
const pilot = (text, more = {}) => ({ from: 'pilot', text, repliedAt: AT, ...more });
const thread = (id, kind, replies, more = {}) => ({ id, kind, title: id, body: 'opened', repo: REPO, postedAt: AT, replies, ...more });

test("a user's last word is unanswered", () => {
  const items = [
    // Read through a pass: the pilot's deck_read handed it over, and reading is not answering.
    thread('itm_u1', 'user', [pilot('hello'), user('is S3 merged?', { deliveredAt: AT })]),
    thread('itm_c1', 'chat', [user('can you check the gate')]),
  ];

  assert.deepEqual(owedThreadsOf(items, REPO), [
    { id: 'itm_u1', line: 'is S3 merged?', why: 'unanswered' },
    { id: 'itm_c1', line: 'can you check the gate', why: 'unanswered' },
  ]);
});

// resume-handed-needs spec 2, L4: the user's words are quoted as saved, never collapsed, up to 1200 characters.
test('a chat reply arrives whole', () => {
  const reply = `first line\n\n  ${'x'.repeat(582)}\tend`;
  assert.equal(reply.length, 600);

  const [owed] = owedThreadsOf([thread('itm_w1', 'chat', [user(reply)])], REPO);

  assert.equal(owed.line, reply, 'all 600 characters, its newlines and spaces kept');
});

test("a user's line is cut only past 1200 characters, and says where the rest is", () => {
  const lineOf = (text) => owedThreadsOf([thread('itm_l1', 'chat', [user(text)])], REPO)[0].line;

  assert.equal(lineOf('y'.repeat(1200)), 'y'.repeat(1200), 'exactly 1200 is kept whole');
  assert.equal(lineOf('y'.repeat(1201)), `${'y'.repeat(1200)}[…clipped, read itm_l1]`);
  assert.equal(lineOf(`${'y'.repeat(1199)}😀z`), `${'y'.repeat(1199)}😀[…clipped, read itm_l1]`, 'a character is never split in two');
});

// yellow-lane A3, now the agent's own promised line only: one line, at most 120 characters.
test("the pilot's promised line is one line, cut past 120 characters", () => {
  const lineOf = (text) => owedThreadsOf([thread('itm_l2', 'chat', [pilot(text, { promise: true })])], REPO)[0].line;

  assert.equal(lineOf('  \n back \t soon '), 'back soon', 'trimmed, its whitespace collapsed');
  assert.equal(lineOf('y'.repeat(120)), 'y'.repeat(120), 'exactly 120 is kept whole');
  assert.equal(lineOf('y'.repeat(121)), `${'y'.repeat(119)}…`, '121 is cut to 120, its last an ellipsis');
});

// resume-handed-needs spec 1, L2: a reply handed to a pilot session that ended before it answered.
test('a delivered reply on a pilot question is held', () => {
  const asked = (id, replies, more = {}) => thread(id, 'question', replies, { owner: 'pilot', ...more });
  const items = [
    asked('itm_h1', [pilot('A or B?'), user('B, and\n  keep the old port', { deliveredAt: AT })]),
    // Not yet handed to any session, answered since, another owner's, a record, closed, or elsewhere: none held.
    asked('itm_h2', [user('A')]),
    asked('itm_h3', [user('A', { deliveredAt: AT }), pilot('A it is')]),
    asked('itm_h4', [user('A', { deliveredAt: AT })], { owner: 'qa' }),
    thread('itm_h5', 'report', [user('thanks', { deliveredAt: AT })], { owner: 'pilot' }),
    asked('itm_h6', [user('A', { deliveredAt: AT })], { resolvedAt: AT, resolution: 'closed by the user' }),
    asked('itm_h7', [user('A', { deliveredAt: AT })], { repo: OTHER }),
  ];

  assert.deepEqual(owedThreadsOf(items, REPO), [{ id: 'itm_h1', line: 'B, and\n  keep the old port', why: 'held' }]);
});

// deck-message-events spec 3: who is owed is read past a deck note that asks nothing, as the state reads it.
test("a quiet deck line hides no one's words", () => {
  const quiet = (event) => pilot('landing started in C:/x-land', { author: 'deck', event });
  const items = [
    thread('itm_k1', 'gate2', [user('Did the migration run?', { deliveredAt: AT }), quiet('landing-progress')], { owner: 'pilot' }),
    thread('itm_k2', 'chat', [user('where is S7?'), quiet('replanned')]),
    thread('itm_k3', 'chat', [pilot('back soon', { promise: true }), quiet('replanned')]),
  ];

  assert.deepEqual(owedThreadsOf(items, REPO), [
    { id: 'itm_k1', line: 'Did the migration run?', why: 'held' },
    { id: 'itm_k2', line: 'where is S7?', why: 'unanswered' },
    { id: 'itm_k3', line: 'back soon', why: 'promised' },
  ]);
});

test('a promise is owed until the next pilot reply', (t) => {
  tempDeck(t);
  const chat = postStored({ kind: 'chat', title: 'chat', body: 'opened', repo: REPO, replies: [user('look at the flake')] });

  callTool('deck_reply', { id: chat.id, text: 'I will come back on it\nonce the gate is in', author: '', promise: true });
  assert.deepEqual(owedThreadsOf(listItems(), REPO), [{ id: chat.id, line: 'I will come back on it once the gate is in', why: 'promised' }]);

  callTool('deck_reply', { id: chat.id, text: 'I will come back to it, promise', author: '' });
  assert.deepEqual(owedThreadsOf(listItems(), REPO), [], 'a plain reply discharges it, whatever its words say');

  assert.throws(() => callTool('deck_reply', { id: chat.id, text: 'later', author: '', promise: 'yes' }), /promise/);
});

test('a closed or answered thread is not owed', () => {
  const items = [
    thread('itm_a1', 'user', [user('why?'), pilot('because')]),
    thread('itm_n1', 'chat', []),
    thread('itm_x1', 'user', [user('still there?')], { resolvedAt: AT, resolution: 'closed by the user' }),
    thread('itm_o1', 'chat', [user('other directory')], { repo: OTHER }),
    thread('itm_q1', 'question', [user('B')], { options: ['A', 'B'] }),
    thread('itm_p1', 'chat', [pilot('on it', { promise: true }), user('thanks'), pilot('done')]),
  ];

  assert.deepEqual(owedThreadsOf(items, REPO), []);
});

// never-stuck S12 (spec 1, 2): a ticket is owed its closing report once its gate2 landed, and an
// architect while it is the live red ticket with no gate1 open on it; both by the ticket's id and title.
const ticket = (id, more = {}) => ({ id, kind: 'ticket', title: `Ticket ${id}`, body: 'spec', repo: REPO, postedAt: AT, sliceCount: 2, replies: [], ...more });
const gate = (id, kind, ticketId, more = {}) => ({ id, kind, title: id, body: 'gate', repo: REPO, postedAt: AT, ticket: ticketId, replies: [], ...more });
const LANDED = { state: 'landed', startedAt: AT, at: AT, sha: '0123456789abcdef', line: 'landed' };

test('a landed gate2 with no report is owed', () => {
  const green = ticket('itm_t1', { state: 'green', title: 'Never\n  stuck' });
  const items = [
    green,
    gate('itm_g2', 'gate2', 'itm_t1', { landing: LANDED, resolvedAt: AT, resolution: 'landed at 0123456' }),
    // Not landed yet, refused, or another directory's: nothing owed.
    ticket('itm_t2', { state: 'green' }),
    gate('itm_g3', 'gate2', 'itm_t2', { landing: { ...LANDED, state: 'running' } }),
    ticket('itm_t3', { state: 'green' }),
    gate('itm_g4', 'gate2', 'itm_t3', { landing: { ...LANDED, state: 'refused' } }),
    ticket('itm_t4', { state: 'green', repo: OTHER }),
    gate('itm_g5', 'gate2', 'itm_t4', { landing: LANDED, repo: OTHER }),
  ];

  assert.deepEqual(owedThreadsOf(items, REPO), [{ id: 'itm_t1', line: 'Never stuck', why: 'report owed' }]);

  // The closing report closes its ticket, and that discharges it.
  const reported = items.map((item) => (item === green ? { ...green, resolvedAt: AT, resolution: 'reported' } : item));
  assert.deepEqual(owedThreadsOf(reported, REPO), []);
});

test('a live red ticket with no gate1 is owed an architect', () => {
  const red = ticket('itm_r1', { state: 'red', live: true, title: 'Re-cut the plan' });
  const items = [
    red,
    // Red but not live, or live in another directory: no architect is owed on it.
    ticket('itm_r2', { state: 'red' }),
    ticket('itm_r3', { state: 'red', live: true, repo: OTHER }),
    gate('itm_q1', 'gate1', 'itm_r1', { resolvedAt: AT, resolution: 'Not yet, withdrawn' }),
  ];

  assert.deepEqual(owedThreadsOf(items, REPO), [{ id: 'itm_r1', line: 'Re-cut the plan', why: 'architect owed' }], 'a closed gate1 is no open one');

  const planned = [...items, gate('itm_q2', 'gate1', 'itm_r1')];
  assert.deepEqual(owedThreadsOf(planned, REPO), [], 'an open gate1 is the architect at work');
});

test('the card reads report owed', async () => {
  const { renderCard } = await import('../ui/render-cards.mjs');
  const green = ticket('itm_c1', { state: 'green' });
  const landed = gate('itm_c2', 'gate2', 'itm_c1', { landing: LANDED });
  const label = /<span class="owed">report owed<\/span>/;

  assert.match(renderCard(green, { items: [green, landed] }), label);
  assert.doesNotMatch(renderCard(green, { items: [green, { ...landed, landing: { ...LANDED, state: 'running' } }] }), label, 'not before it lands');
  const closed = { ...green, resolvedAt: AT, resolution: 'reported' };
  assert.doesNotMatch(renderCard(closed, { items: [closed, landed] }), label, 'not once the report closed it');
});

test('the record route serves it', async (t) => {
  const base = await deckOnAPort(t);
  postStored({ kind: 'user', title: 'ask', body: 'opened', repo: REPO, replies: [user('where is S7?')] });
  postStored({ kind: 'chat', title: 'chat', body: 'opened', repo: REPO, replies: [pilot('back soon', { promise: true })] });

  const served = await (await fetch(`${base}/api/record?repo=${encodeURIComponent(REPO)}`)).json();

  assert.deepEqual(served.owed, owedThreadsOf(listItems(), REPO));
  assert.deepEqual(served.owed.map((owed) => owed.why), ['unanswered', 'promised']);
});
