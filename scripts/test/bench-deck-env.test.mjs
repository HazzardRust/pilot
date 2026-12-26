import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daemonEnv } from '../bench-deck.mjs';

test("bench-deck's scratch daemon starts no lander", () => {
  const env = daemonEnv('/scratch/deck', 4999);
  assert.equal(env.PILOT_DECK_NO_START, '1');
  assert.equal(env.PILOT_DECK_DIR, '/scratch/deck');
  assert.equal(env.PILOT_DECK_PORT, '4999');
  assert.equal(env.PILOT_DECK_NO_OPEN, '1');
});
