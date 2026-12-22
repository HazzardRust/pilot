/**
 * S4 of deck-message-events (spec 4, 5): a deck message that asks for nothing wakes nobody and holds no turn, and it
 * never hides the user's reply, or a line still owed, that it was written after.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { EVENT } from '../../hooks/lib/deck-events.js';
import { KIND_GATE2, SIGN_OFF, threadState } from '../items.mjs';
import { addReply, listItems, postItem, repliesSince, settleLanding } from '../store.mjs';
import { LANDING_INTERRUPTED, beginLanding, interruptLandings, noteDeck } from '../store-items.mjs';
import { aTicket, takeLive, tempDeck } from '../testUtils.mjs';

const hook = createRequire(import.meta.url)('../../hooks/lib/deck.js');

const QUIET = ['drift-kept', 'landing-progress', 'pr-opened', 'replanned', 'worktrees-pruned'];
const stored = (id) => listItems().find((item) => item.id === id);
/** Whether the Stop hook holds the pilot's turn on this thread. */
const held = (id) => hook.unanswered([stored(id)], [], 0, stored(id).repo).length === 1;
const gate2 = () => postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', pr: '#250', sha: '0305827', ticket: takeLive(aTicket('Lands', 'green').id).id });

for (const event of Object.values(EVENT)) {
  const count = QUIET.includes(event) ? 0 : 1;
  test(`a ${event} message wakes the pilot ${count} times`, (t) => {
    tempDeck(t);
    const { id } = aTicket('Noted', 'yellow');
    noteDeck(id, event, 'What happened.');
    assert.equal(repliesSince(0).replies.length, count, 'handed to pilot wait');
    assert.equal(held(id), count === 1, 'held at the Stop hook');
    assert.equal(stored(id).replies.at(-1).event, event, 'and it is on the thread either way');
  });
}

test('a quiet message hides no reply', (t) => {
  tempDeck(t);
  const { id } = aTicket('Asked', 'yellow');
  noteDeck(id, EVENT.prOpened, 'feature PR #279 opened');
  assert.equal(threadState(stored(id)), 'posted', 'nobody has said anything yet');
  addReply(id, 'Why is this slow?');
  noteDeck(id, EVENT.prOpened, 'feature PR #280 opened');
  noteDeck(id, EVENT.replanned, 'Replanned at bbe99fa by pilot: unchanged');
  assert.equal(held(id), true);
  assert.equal(threadState(stored(id)), 'not picked up yet');
});

test('a quiet message hides no line the pilot still owes', (t) => {
  tempDeck(t);
  const { id } = aTicket('Idle one', 'yellow');
  noteDeck(id, EVENT.idle, 'Idle 20m');
  noteDeck(id, EVENT.worktreesPruned, 'worktrees after planned: nothing to prune');
  assert.equal(held(id), true);
  assert.equal(threadState(stored(id)), 'idle');
});

test('a restart mid-landing still wakes', (t) => {
  tempDeck(t);
  const { id } = gate2();
  beginLanding(id, { worktree: 'C:/x-land' });
  assert.equal(repliesSince(0).replies.length, 0);
  assert.equal(interruptLandings(() => false), 1);
  const line = stored(id).replies.at(-1);
  assert.equal(line.text, LANDING_INTERRUPTED);
  assert.ok(Number.isInteger(line.seq));
  assert.equal(threadState(stored(id)), 'landing ended short');
  assert.equal(held(id), true);
});
