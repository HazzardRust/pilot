/**
 * A revised gate1 supersedes the older one (gate1-over-plain-questions spec 5, A1): posting a gate1 closes
 * its ticket's older open gate1 in the same write, so the user finds only the revised Gate 1 open.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE1 } from '../items.mjs';
import { DeckRefusal, addReply, listItems, postItem, reopenItem, resolveItem } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';

const REPO = path.join('D:', 'work', 'pilot');
const ARCHITECT = 'pilot:pilot-architect';
const PLAN = { artefact: 'docs/design/x/architecture.md', sha: '31efcb0', locked: 3, slices: '| S1 | x | 1 |' };

const merged = (ticket) =>
  resolveItem(postItem({ kind: 'question', title: 'Merge?', body: 'Nothing shares its surface.', repo: REPO, ticket, author: ARCHITECT }).id, 'merged nothing', ARCHITECT);
const newTicket = () => {
  const evidence = withTicket(PLAN, REPO);
  merged(evidence.ticket);
  return evidence;
};
const postGate1 = (evidence, title = 'Gate 1') => postItem({ kind: KIND_GATE1, title, body: 'The design.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices', repo: REPO, ...evidence });
const reread = (id) => listItems().find((item) => item.id === id);

test('a second gate1 closes the first', (t) => {
  tempDeck(t);
  const evidence = newTicket();
  const first = postGate1(evidence);
  const second = postGate1(evidence, 'Gate 1, revised');
  const closed = reread(first.id);
  assert.equal(closed.resolution, `superseded by ${second.id}`);
  assert.ok(closed.resolvedAt, 'resolvedAt set');
  assert.equal(reread(second.id).resolution, undefined, 'the revised gate1 is open');
  assert.equal(reread(evidence.ticket).state, 'red', 'the ticket is still red');
});

test("another ticket's gate1 is untouched", (t) => {
  tempDeck(t);
  const one = newTicket();
  const other = postGate1(one);
  const two = newTicket();
  postGate1(two);
  assert.equal(reread(other.id).resolution, undefined, "the other ticket's gate1 stays open");
});

test('a gate1 over a signed open gate1 is refused naming it, and the signed one stays open', (t) => {
  tempDeck(t);
  const evidence = newTicket();
  const signed = postGate1(evidence);
  addReply(signed.id, 'Sign off');
  assert.throws(() => postGate1(evidence, 'Gate 1, revised'), (error) => error instanceof DeckRefusal && error.message.includes(signed.id));
  assert.equal(reread(signed.id).resolution, undefined, 'the signed gate1 stays open');
});

test('a superseded gate1 is not reopened, by Reopen or a typed reply, so it cannot be signed (QA B1)', (t) => {
  tempDeck(t);
  const evidence = newTicket();
  const first = postGate1(evidence);
  const second = postGate1(evidence, 'Gate 1, revised');
  const refusedNaming = (error) => error instanceof DeckRefusal && error.message.includes(second.id);
  assert.throws(() => reopenItem(first.id), refusedNaming);
  assert.throws(() => addReply(first.id, 'Sign off'), refusedNaming);
  assert.equal(reread(first.id).resolution, `superseded by ${second.id}`, 'the stale gate1 stays closed');
});

test('a refused gate1 supersedes nothing', (t) => {
  tempDeck(t);
  const evidence = newTicket();
  const first = postGate1(evidence);
  postItem({ kind: 'question', title: 'Which?', body: 'Blocks the plan.', repo: REPO, ticket: evidence.ticket, blocking: true, options: ['Yes', 'No'], recommended: 'Yes' });
  assert.throws(() => postGate1(evidence, 'Gate 1, revised'), (error) => error instanceof DeckRefusal && /open blocking question/.test(error.message));
  assert.equal(reread(first.id).resolution, undefined, 'the first gate1 stays open');
});
