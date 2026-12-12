/**
 * `pilot wait` spells a reply the deck took as a default `DEFAULT`, so nobody reads it as the user's answer
 * (stuck-stash spec 4). A user's reply keeps its `REPLY` line: `./wait.test.mjs` pins that.
 */
import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { printed } = await import('../wait.mjs');

test('a default reads as a default', () => {
  const line = printed({ itemId: 'itm_abc123', title: 'Pick a lane', text: 'Took the recommended option.', from: 'deck', default: true });
  assert.ok(line.startsWith('DEFAULT itm_'), line);
  assert.ok(!line.includes('REPLY'), line);
  assert.ok(line.includes('"Pick a lane"\nTook the recommended option.\n'), line);
});

test('a user reply is unchanged', () => {
  const line = printed({ itemId: 'itm_abc123', title: 'Pick a lane', text: 'B', from: 'user' });
  assert.equal(line, 'REPLY itm_abc123 "Pick a lane"\nB\n\n');
  assert.equal(printed({ itemId: 'itm_abc123', title: 'Pick a lane', text: 'B', from: 'user', default: false }), line);
});
