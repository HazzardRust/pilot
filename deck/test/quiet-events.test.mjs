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
import { addPilotMessage, addReply, listItems, postItem, repliesSince, settleLanding } from '../store.mjs';
import { LANDING_INTERRUPTED, beginLanding, interruptLandings, noteDeck } from '../store-items.mjs';
import { aTicket, takeLive, tempDeck } from '../testUtils.mjs';
import { renderMessages } from '../ui/render-parts.mjs';
import { readDeck } from '../view/reads.mjs';
import { threadView } from '../view/thread.mjs';

const hook = createRequire(import.meta.url)('../../hooks/lib/deck.js');

const QA = 'pilot:pilot-qa';
const QUIET = ['command-pressed', 'drift-kept', 'landing-progress', 'limit-wait', 'plan-changed', 'pr-opened', 'pr-waiting', 'replanned', 'screenshots', 'servers-stopped', 'worktrees-pruned'];
const stored = (id) => listItems().find((item) => item.id === id);
/** Whether the Stop hook holds the pilot's turn on this thread. */
const held = (id) => hook.unanswered([stored(id)], [], 0, stored(id).repo).length === 1;
const gate2 = (author) => postItem({ author, kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', pr: '#250', sha: '0305827', ticket: takeLive(aTicket('Lands', 'green').id).id });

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

test("a landing's progress answers the press and the short landing before it", (t) => {
  tempDeck(t);
  for (const press of [SIGN_OFF, `${SIGN_OFF}\n\nShip it.`]) {
    const { id } = gate2();
    addReply(id, press);
    assert.equal(held(id), true);
    beginLanding(id, { worktree: 'C:/x-land' });
    assert.equal(held(id), false, 'the deck is acting on the press');
    assert.equal(threadState(stored(id)), 'the pilot replied');
    settleLanding(id, { ok: false, line: 'NOT landed: npm test failed' });
    assert.equal(held(id), true);
    beginLanding(id, { worktree: 'C:/x-land' });
    assert.equal(held(id), false, 'the lander is landing it again');
    assert.equal(threadState(stored(id)), 'the pilot replied');
  }
});

test("a landing's progress hides no typed reply, before it or after", (t) => {
  tempDeck(t);
  const { id } = gate2();
  const waits = (why) => {
    assert.equal(held(id), true, why);
    assert.equal(threadState(stored(id)), 'not picked up yet', why);
  };
  addReply(id, SIGN_OFF);
  beginLanding(id, { worktree: 'C:/x-land' });
  addReply(id, 'Did the migration run?');
  waits('typed after the progress line');
  settleLanding(id, { ok: true, sha: '1a2b3c4', line: 'landed feat/x' });
  waits('and still there once the landing settles');
});

test('a reply a pass carries is not hidden by the progress after it', (t) => {
  tempDeck(t);
  const { id } = gate2(QA);
  addReply(id, 'Did the migration run?');
  addPilotMessage(id, 'Yours.', QA, 'pilot');
  assert.ok(stored(id).replies.at(-1).carries.length === 1, 'the pass carries the reply');
  beginLanding(id, { worktree: 'C:/x-land' });
  assert.equal(held(id), true);
  assert.equal(threadState(stored(id)), 'not picked up yet');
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

test('a thread shows a deck message with its label, on the page and in Rune', (t) => {
  tempDeck(t);
  const { id } = aTicket('Opened', 'yellow');
  noteDeck(id, EVENT.prOpened, 'feature PR #280 opened');
  addPilotMessage(id, 'Read it.', 'pilot');
  const [note, said] = renderMessages(stored(id)).split('<div class="reply').slice(1);
  assert.match(note, /<span class="who by-deck">deck · PR opened · <time/);
  assert.doesNotMatch(said, /PR opened/, 'only the deck message wears it');
  const [first, second] = threadView(readDeck(), { id }).messages;
  assert.equal(first.text, '**PR opened**\n\nfeature PR #280 opened');
  assert.equal(second.text, 'Read it.');
});

test('a deck message stored before events shows no label', (t) => {
  tempDeck(t);
  const { id } = aTicket('Old', 'yellow');
  const old = { ...stored(id), replies: [{ from: 'pilot', author: 'deck', text: 'landing started in D:/w', repliedAt: '2026-12-01T00:00:00Z' }] };
  assert.match(renderMessages(old), /<span class="who by-deck">deck · <time/);
});
