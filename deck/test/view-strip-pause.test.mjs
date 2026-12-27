/**
 * deck-message-events S8 (spec 7): the right strip's data carries the deck-wide pause, read from the store the
 * way every view is, so Rune draws what the web deck draws.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tempDeck } from '../testUtils.mjs';

const { setPause } = await import('../deck-pause.mjs');
const { readDeck } = await import('../view/reads.mjs');
const { stripView } = await import('../view/strip.mjs');

test('the view carries the pause', (t) => {
  tempDeck(t);
  const drawn = () => stripView(readDeck({ agents: {}, held: [] })).pause;

  assert.equal(drawn(), null, 'a deck never paused');

  const { at } = setPause(true, 'user');
  assert.deepEqual(drawn(), { at }, 'when, and nothing else the store holds');

  setPause(false, 'user');
  assert.equal(drawn(), null, 'resumed');
});
