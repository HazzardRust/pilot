/**
 * S1 of gate1-over-plain-questions (spec 1, 2, 3; L2-L5): one rule, `gateHolds`, says which open
 * questions hold a gate's post and which its Sign-off press. A gate1 or a signoff posts over a plain
 * question and its press waits for it; a blocking question still refuses the post; a gate2 is as before.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE1, KIND_GATE2, KIND_QUESTION, KIND_SIGNOFF, KIND_TICKET, KIND_WALKTHROUGH, SIGN_OFF } from '../items.mjs';
import { STOP_TITLE, gateHolds } from '../gate-holds.mjs';
import { DeckRefusal, addReply, listItems, postItem, resolveItem } from '../store.mjs';
import { postStored, shapedTicketBody, takeLive, tempDeck } from '../testUtils.mjs';

const REPO = path.resolve('D:/work/pilot');

const redTicket = () => takeLive(postItem({ kind: KIND_TICKET, title: 'Planned', body: shapedTicketBody('Planned'), repo: REPO }).id);
const ask = (ticket, extra = {}) =>
  postItem({ kind: KIND_QUESTION, title: 'Which port?', body: 'which?', repo: REPO, options: ['A', 'B'], recommended: 'A', ticket: ticket.id, ...extra });
const aGate1 = (ticket) => postItem({
  kind: KIND_GATE1, title: 'Gate 1', body: 'design\nBase: pilot\nExpected size: 100 changed lines in 1 layer', repo: REPO, artefact: 'docs/design/x/architecture.md', sha: '0305827',
  locked: 1, slices: '| S1 |', sliceCount: 1, surface: false, branch: 'feat/x', ticket: ticket.id,
});
const aSignoff = () => postItem({ kind: KIND_SIGNOFF, title: 'Done?', body: 'Satisfied?', repo: REPO });
const reread = (id) => listItems().find((item) => item.id === id);
const refusedNaming = (...words) => (error) => error instanceof DeckRefusal && words.every((word) => error.message.includes(word));

test('a gate1 and a signoff post over a plain question, which holds only their press', (t) => {
  tempDeck(t);
  const ticket = redTicket();
  const plain = ask(ticket);
  for (const kind of [KIND_GATE1, KIND_SIGNOFF]) {
    assert.deepEqual(gateHolds(listItems(), { kind, repo: REPO, ticket: ticket.id }), { post: [], press: [plain.id] }, kind);
  }
  assert.equal(aGate1(ticket).kind, KIND_GATE1);
  assert.equal(aSignoff().kind, KIND_SIGNOFF);
});

test("the deck's message about a stop holds no plan and no signoff, and any other question with no ticket holds the signoff", (t) => {
  tempDeck(t);
  const gates = [aGate1(redTicket()), aSignoff()];
  postItem({ kind: KIND_QUESTION, title: STOP_TITLE, body: 'All wait.', repo: REPO, options: ['Seen'] });
  const plain = postItem({ kind: KIND_QUESTION, title: 'Which port?', body: 'which?', repo: REPO, options: ['A', 'B'], recommended: 'A' });
  assert.throws(() => addReply(gates[1].id, SIGN_OFF), refusedNaming('waits for 1 open question(s)', plain.id));
  resolveItem(plain.id, 'A');
  for (const gate of gates) {
    addReply(gate.id, SIGN_OFF);
    assert.equal(reread(gate.id).replies.at(-1).text, SIGN_OFF, gate.kind);
  }
});

test('a blocking question still refuses the gate1 and the signoff post, by name', (t) => {
  tempDeck(t);
  const ticket = redTicket();
  const blocker = ask(ticket, { blocking: true });
  assert.deepEqual(gateHolds(listItems(), { kind: KIND_GATE1, repo: REPO, ticket: ticket.id }), { post: [blocker.id], press: [blocker.id] });
  assert.throws(() => aGate1(ticket), refusedNaming('gate1', blocker.id));
  assert.throws(() => aSignoff(), refusedNaming('signoff', blocker.id));
});

test("a gate2's post and press are both its ticket's blocking items, and another kind holds nothing", (t) => {
  tempDeck(t);
  const ticket = takeLive(postStored({ kind: KIND_TICKET, title: 'Built', body: shapedTicketBody('Built'), repo: REPO, sliceCount: 3, state: 'yellow' }).id);
  ask(ticket);
  const blocker = ask(ticket, { blocking: true, title: 'Schema?' });
  assert.deepEqual(gateHolds(listItems(), { kind: KIND_GATE2, repo: REPO, ticket: ticket.id }), { post: [blocker.id], press: [blocker.id] });
  assert.deepEqual(gateHolds(listItems(), { kind: KIND_GATE2, repo: REPO }).press, [], 'a gate2 naming no ticket waits on no press, as before');
  assert.deepEqual(gateHolds(listItems(), { kind: KIND_WALKTHROUGH, repo: REPO, ticket: ticket.id }), { post: [], press: [] });
});

// standard-steps S2, spec 9 (A3): a gate1 waits only for its own ticket's questions.
test("an analyst's question holds no plan", (t) => {
  tempDeck(t);
  const ticket = redTicket();
  const loose = postItem({ kind: KIND_QUESTION, title: 'Which cause?', body: 'which?', repo: REPO, options: ['A', 'B'], recommended: 'A' });
  assert.deepEqual(gateHolds(listItems(), { kind: KIND_GATE1, repo: REPO, ticket: ticket.id }), { post: [], press: [] });
  assert.deepEqual(gateHolds(listItems(), { kind: KIND_SIGNOFF, repo: REPO }).press, [loose.id], 'a signoff still waits');
  const gate1 = aGate1(ticket);
  addReply(gate1.id, SIGN_OFF);
  resolveItem(gate1.id, 'signed');
  assert.equal(reread(ticket.id).state, 'yellow', 'the plan is signed over it');
});

test('the Sign off press waits for the open plain question, and is taken once it closes', (t) => {
  tempDeck(t);
  const ticket = redTicket();
  const plain = ask(ticket);
  const gate1 = aGate1(ticket);
  assert.throws(() => addReply(gate1.id, SIGN_OFF), refusedNaming(plain.id));
  resolveItem(plain.id, 'A');
  addReply(gate1.id, SIGN_OFF);
  resolveItem(gate1.id, 'signed');
  assert.equal(reread(ticket.id).state, 'yellow', 'the signed close wrote the plan');
});

test('a press made before a question still cannot close the gate1', (t) => {
  tempDeck(t);
  const ticket = redTicket();
  const gate1 = aGate1(ticket);
  addReply(gate1.id, SIGN_OFF);
  const plain = ask(ticket);
  assert.throws(() => resolveItem(gate1.id, 'signed'), refusedNaming(plain.id));
  assert.equal(reread(ticket.id).state, 'red', 'no plan over an open question');
});
