/**
 * deck-view-worker S4: the view worker never idles waiting on main between jobs (spec 4). Under 20 views
 * main is busy answering pings, so a pool that hands the worker its next job only once main has heard
 * the last one left the worker idle about half the time.
 *
 * Every test takes its own store directory; nothing here touches port 4321 or the real store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { tempDeck } from '../testUtils.mjs';

const { createViewPool } = await import('../view-pool.mjs');

const NEXT_ENTRY = new URL('./fixtures/view-worker-next.mjs', import.meta.url);
const HOME = { screen: 'home', run: null, all: false, ticket: null, id: null };
const ROSTER = { agents: [], held: [] };

test('the worker holds the next job before main hears the last', async (t) => {
  tempDeck(t);
  const pool = createViewPool({ entry: NEXT_ENTRY });
  t.after(() => pool.close());

  const answers = await Promise.all([pool.build({ ...HOME, id: 'first' }, ROSTER), pool.build(HOME, ROSTER)]);
  assert.deepEqual(answers, ['queued', 'next'], 'the second job was on the worker while it built the first, and each job got its own answer');
});
