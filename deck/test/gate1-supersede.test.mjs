/**
 * A revised gate1 supersedes the older one (gate1-over-plain-questions spec 5, A1): posting a gate1 closes
 * its ticket's older open gate1 in the same write, so the user finds only the revised Gate 1 open.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE1 } from '../items.mjs';
import { olderGate1s } from '../gate-holds.mjs';
import { DeckRefusal, listItems, postItem, resolveItem } from '../store.mjs';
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
const postGate1 = (evidence, title = 'Gate 1') => postItem({ kind: KIND_GATE1, title, body: 'The design.\nBase: pilot', repo: REPO, ...evidence });
const reread = (id) => listItems().find((item) => item.id === id);

test('a second gate1 closes the first', (t) => {
  tempDeck(t);
  const evidence = newTicket();
  const first = postGate1(evidence);
  assert.deepEqual(olderGate1s(listItems(), { ticket: evidence.ticket, repo: REPO }).map((item) => item.id), [first.id]);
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
  assert.deepEqual(olderGate1s(listItems(), { ticket: two.ticket, repo: REPO }), []);
  postGate1(two);
  assert.equal(reread(other.id).resolution, undefined, "the other ticket's gate1 stays open");
});

test('a gate1 naming no ticket supersedes nothing', (t) => {
  tempDeck(t);
  postGate1(newTicket());
  assert.deepEqual(olderGate1s(listItems(), { repo: REPO }), []);
});

test('a refused gate1 supersedes nothing', (t) => {
  tempDeck(t);
  const evidence = newTicket();
  const first = postGate1(evidence);
  postItem({ kind: 'question', title: 'Which?', body: 'Blocks the plan.', repo: REPO, ticket: evidence.ticket, blocking: true, options: ['Yes', 'No'], recommended: 'Yes' });
  assert.throws(() => postGate1(evidence, 'Gate 1, revised'), (error) => error instanceof DeckRefusal && /open blocking question/.test(error.message));
  assert.equal(reread(first.id).resolution, undefined, 'the first gate1 stays open');
});
