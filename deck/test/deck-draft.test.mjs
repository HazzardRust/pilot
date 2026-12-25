/**
 * deck-in-memory S2: the draft a writer edits over the shared tree (spec 1, 12, A5). The tree a test starts from is
 * one `settle` gave, as the store's is.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { draftOf, settle } from '../deck-draft.mjs';

const DECK = {
  seq: 1,
  items: [
    { id: 'a', title: 'A', replies: [{ text: 'one' }], plan: { slices: ['S1'] } },
    { id: 'b', title: 'B', replies: [] },
    { id: 'c', title: 'C', replies: [] },
  ],
};
const treeOf = (deck) => settle(draftOf(deck));

/** Every kind of edit the write sites make: a field set, one deleted, a push, a splice, a sort, a list replaced. */
function editEverything(deck) {
  deck.seq += 1;
  const [a, b] = deck.items;
  a.title = 'changed';
  a.replies[0].text = 'changed';
  a.replies.push({ text: 'two' });
  delete a.plan.slices;
  Object.assign(b, { state: 'red', resolvedAt: 'now' });
  deck.items.splice(2, 1);
  deck.items.sort((x, y) => y.id.localeCompare(x.id));
  deck.items = deck.items.filter((item) => item.id !== 'b');
  deck.added = [{ repo: 'r' }];
}

test('an edit never reaches the shared copy', () => {
  const tree = treeOf(DECK);
  const before = structuredClone(tree);

  const draft = draftOf(tree);
  editEverything(draft);

  assert.deepEqual(tree, before);
  assert.deepEqual(draftOf(tree), before, 'the unsaved edits are gone from the next draft');
  assert.throws(() => { tree.items[0].title = 'x'; }, TypeError);
});

test('a draft reads and saves as a plain copy given the same edits', () => {
  const plain = structuredClone(DECK);
  const draft = draftOf(treeOf(DECK));
  editEverything(plain);
  editEverything(draft);

  assert.deepEqual(draft, plain);
  assert.equal(JSON.stringify(draft), JSON.stringify(plain));
  assert.equal(JSON.stringify(settle(draft)), JSON.stringify(plain));
});

test('a saved thread can be edited and saved again', () => {
  const tree = treeOf(DECK);
  const draft = draftOf(tree);
  const [thread] = draft.items;
  const added = { id: 'd', replies: [] };

  thread.title = 'first';
  draft.items.push(added);
  const first = settle(draft);
  thread.replies.push({ text: 'second' });
  added.replies.push({ text: 'on the new one' });
  const second = settle(draft);

  assert.equal(second.items[0].title, 'first');
  assert.deepEqual(second.items[0].replies.map((reply) => reply.text), ['one', 'second']);
  assert.deepEqual(second.items[3].replies, [{ text: 'on the new one' }]);
  assert.deepEqual(first.items[3].replies, [], 'the first save is not changed by the second');
  assert.equal(first.items[1], tree.items[1], 'an untouched thread is the same object');
  assert.equal(second.items[1], tree.items[1]);
  assert.equal(second.items[0].plan, tree.items[0].plan, 'and so is an untouched part of an edited one');
});

test('a thread moved into a new list is still the draft, edits after the move included', () => {
  const draft = draftOf(treeOf(DECK));
  const [a] = draft.items;
  draft.items = [{ ...draft.items[1], under: a }];
  a.replies.push({ text: 'late' });

  assert.equal(draft.items[0].under, a);
  assert.deepEqual(settle(draft).items[0].under.replies.map((reply) => reply.text), ['one', 'late']);
});

test('two fields given one list in a save are two lists to the next edit', () => {
  const made = draftOf(treeOf({}));
  made.left = made.right = ['x'];
  const next = draftOf(settle(made));
  next.left.push('y');

  assert.deepEqual(settle(next), { left: ['x', 'y'], right: ['x'] });
});

test('an edit that puts back what was there changes nothing', () => {
  const tree = treeOf(DECK);
  const draft = draftOf(tree);
  draft.items[0].title = 'B';
  draft.items[0].title = 'A';

  assert.equal(settle(draft), tree);
});

test('only a whole draft settles', () => {
  const draft = draftOf(treeOf(DECK));
  for (const other of [null, structuredClone(DECK), settle(draft), draft.items]) assert.throws(() => settle(other), TypeError);
});

test('an edit a draft cannot keep throws', () => {
  const draft = draftOf(treeOf(DECK));
  assert.throws(() => Object.defineProperty(draft, 'seq', { get: () => 2 }), TypeError);
  assert.throws(() => Object.freeze(draft.items), TypeError);
});
