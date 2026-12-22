/**
 * `pilot wait` prints a deck message as the deck's (deck-message-events spec 6): `DECK`, the event's name and its next
 * step, never the user's `REPLY`. A default keeps `DEFAULT`, and a line stored before events still prints.
 */
import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EVENT, EVENTS } from '../../hooks/lib/deck-events.js';

const { printed } = await import('../wait.mjs');

const said = (fields) => printed({ itemId: 'itm_abc123', title: 'Pick a lane', kind: 'ticket', text: 'the text', from: 'deck', ...fields });

test("a deck line is the deck's", () => {
  const line = said({ event: EVENT.idle });
  assert.ok(line.startsWith('DECK idle itm_abc123 "Pick a lane"\nthe text\n'), line);
  assert.ok(line.trimEnd().endsWith(EVENTS[EVENT.idle].next), line);
  assert.ok(!line.includes('REPLY'), line);
});

test('default and user unchanged', () => {
  assert.equal(said({ default: true, event: EVENT.defaultTaken }), 'DEFAULT itm_abc123 "Pick a lane"\nthe text\n\n');
  assert.equal(said({ from: 'user' }), 'REPLY itm_abc123 "Pick a lane"\nthe text\n\n');
});

test('an old line still prints', () => {
  const line = said({});
  assert.ok(line.startsWith('DECK deck note itm_abc123 "Pick a lane"\nthe text\n'), line);
  assert.ok(said({ kind: 'question' }).startsWith('DECK paused itm_abc123 '), 'a question\'s old line is its pause');
});
