/**
 * Spec 11 of run-record: a verdict waits for open questions.
 *
 * The pilot of this run posted the spec while three questions were still
 * open, and the user asked for that to be made impossible rather than
 * remembered (itm_4073564252ff, 2026-09-23). So the refusal is the daemon's,
 * in `postItem` (L22, ADR 0029): it holds for every writer, and it names what
 * to answer first. The `spec` kind is retired (thread-kinds spec 25, ADR 0057);
 * the refusal stays for `signoff`, `gate1` and `gate2`.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { GATED_KINDS, KIND_GATE1, KIND_GATE2, KIND_SIGNOFF, SIGN_OFF, chosenOf } from '../items.mjs';
import { DeckRefusal, addReply, listItems, postItem, resolveItem } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';

const REPO = 'D:/work/pilot';

const aQuestion = (over = {}) =>
  postItem({ kind: 'question', title: 'Which port?', body: 'Pick one.', options: ['a', 'b'], repo: REPO, ...over });

const aSignoff = (over = {}) => postItem({ kind: KIND_SIGNOFF, title: 'Done?', body: 'Satisfied?', repo: REPO, ...over });

// The architect's resolved merge thread naming `ticket`: a gate1 waits for one while another red
// ticket shares its repository (merge-first spec 5, L13), as a parked earlier ticket does here.
const ARCHITECT = 'pilot:pilot-architect';
const merged = (ticket) =>
  resolveItem(postItem({ kind: 'question', title: 'Merge?', body: 'Nothing shares its surface.', repo: REPO, ticket, author: ARCHITECT }).id, 'merged nothing', ARCHITECT);
const aGate1 = () => {
  const { ticket } = withTicket({}, REPO);
  merged(ticket);
  return postItem({
    kind: KIND_GATE1,
    title: 'Gate 1',
    body: 'The design.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices',
    repo: REPO,
    artefact: 'docs/design/x/architecture.md',
    sha: '0305827',
    locked: 3,
    slices: '| S1 |',
    sliceCount: 3,
    branch: 'feat/x',
    surface: false,
    ticket,
  });
};

/** The refusal `act` throws, which must be a DeckRefusal and nothing else. */
function refusalOf(post) {
  try {
    post();
  } catch (err) {
    assert.ok(err instanceof DeckRefusal, `expected a DeckRefusal, got ${err}`);
    return err.message;
  }
  assert.fail('it was accepted');
}

test('the kinds held for open questions are the sign-off and the gates', () => {
  assert.deepEqual(GATED_KINDS, [KIND_SIGNOFF, KIND_GATE1, KIND_GATE2]);
});

test("a signoff and a gate1 post over a plain question, and their Sign off waits for it: a gate1's only on its own ticket (gate1-over-plain-questions L2, standard-steps A3)", (t) => {
  tempDeck(t);
  const open = aQuestion();
  const gates = [aSignoff(), aGate1()];
  const own = aQuestion({ ticket: gates[1].ticket });
  const messages = gates.map((gate) => refusalOf(() => addReply(gate.id, SIGN_OFF)));
  for (const message of messages) {
    assert.match(message, new RegExp(own.id));
    assert.match(message, /open question/);
  }
  assert.match(messages[0], new RegExp(open.id), 'a signoff waits for the ticketless one too');
  assert.doesNotMatch(messages[1], new RegExp(open.id), 'a gate1 does not');
  resolveItem(open.id, 'a');
  resolveItem(own.id, 'a');
  for (const gate of gates) addReply(gate.id, SIGN_OFF);
  assert.deepEqual(listItems().filter((item) => gates.some((gate) => gate.id === item.id)).map(chosenOf), [SIGN_OFF, SIGN_OFF]);
});

test('the press refusal names every open question, and none that is closed', (t) => {
  tempDeck(t);
  const first = aQuestion();
  const second = aQuestion({ title: 'Which colour?' });
  const closed = aQuestion({ title: 'Settled' });
  resolveItem(closed.id, 'a');
  const signoff = aSignoff();
  const message = refusalOf(() => addReply(signoff.id, SIGN_OFF));
  assert.match(message, new RegExp(first.id));
  assert.match(message, new RegExp(second.id));
  assert.doesNotMatch(message, new RegExp(closed.id));
});

test('a question in another directory does not hold a signoff', (t) => {
  tempDeck(t);
  aQuestion({ repo: 'D:/work/elsewhere' });
  assert.equal(aSignoff().kind, KIND_SIGNOFF);
});

test('an open signoff does not hold another; only a question does', (t) => {
  tempDeck(t);
  aSignoff();
  postItem({ kind: 'walkthrough', title: 'Try it', body: 'Steps.', repo: REPO });
  postItem({ kind: 'handoff', title: 'Handing off', body: 'Next.', repo: REPO });
  assert.equal(aSignoff({ title: 'Again' }).kind, KIND_SIGNOFF);
});

test('a walkthrough and both handoffs are never held', (t) => {
  tempDeck(t);
  aQuestion();
  assert.equal(postItem({ kind: 'walkthrough', title: 'Try it', body: 'Steps.', repo: REPO }).kind, 'walkthrough');
  assert.equal(postItem({ kind: 'handoff', title: 'Next', body: 'Go.', repo: REPO }).kind, 'handoff');
  assert.equal(postItem({ kind: 'crew-handoff', title: 'FYI', body: 'Hi.', repo: REPO }).kind, 'crew-handoff');
});
