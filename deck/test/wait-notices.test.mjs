/**
 * wait-notices S1 (spec 1, 2, 5, 6, 7; L2, L3, A1): agents waiting in rounds stop refreshing every tab.
 *
 * Every claim is about time, so the clock is this file's own: `Date` and `setTimeout` are mocked
 * and ticked through, and the notices are what `watchAgents`' listener is called with. Literal
 * times stand where a constant would, so the counts read the same against the code before this
 * slice and after it.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

const { forgetAgents, heldWaits, holdWait, holdsWait, listAgents, noteAgent, watchAgents } = await import('../agents.mjs');
const { repoKey } = await import('../runs.mjs');

const MINE = path.join(os.tmpdir(), 'wait-notices-mine');
const START = Date.parse('2026-12-01T09:00:00.000Z');
// The spec's own numbers, never read back off the module: the grace and the roster window.
const GRACE_MS = 10_000;
const ROSTER_MS = 150_000;

/** A fresh roster and clock, and every notice the daemon would send, by source. */
function ownClock(t) {
  forgetAgents();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: START });
  const told = [];
  watchAgents((source) => told.push(source));
  t.after(() => {
    watchAgents(() => {});
    forgetAgents();
  });
  return told;
}

test('waiting agents stay on the roster', (t) => {
  const told = ownClock(t);
  // Five agents, each beating once per 2-minute wait round, a second apart: 0, 120 and 240 s.
  // The clock moves a second at a time, so each sweep runs at its own moment.
  for (let second = 0; second < 250; second += 1) {
    const n = second % 120;
    if (n < 5) noteAgent({ agentId: `a${n}`, agentType: 'pilot:pilot-implementer', cwd: MINE });
    t.mock.timers.tick(1_000);
  }
  assert.ok(told.length <= 7, `${told.length} notices for five agents waiting in rounds: ${told.join(' ')}`);
  assert.equal(listAgents()[repoKey(MINE)].length, 5, 'and all five are still listed');
});

test('a re-held poll says nothing', (t) => {
  const told = ownClock(t);
  // Sixteen polls, each held 30 s and re-held 1 s after its release.
  let beforeLastRelease = null;
  for (let poll = 0; poll < 16; poll += 1) {
    const release = holdWait(MINE, 'pilot');
    t.mock.timers.tick(30_000);
    if (poll === 15) beforeLastRelease = [...told];
    release();
    if (poll < 15) t.mock.timers.tick(1_000);
  }
  t.mock.timers.tick(60_000);
  assert.ok(told.length <= 12, `${told.length} notices for sixteen polls: ${told.join(' ')}`);
  assert.deepEqual(beforeLastRelease, ['wait-hold'], 'nothing between the first hold and the last release');
});

test('a real release is told 10 s late', (t) => {
  const told = ownClock(t);
  const release = holdWait(MINE, 'pilot');
  release();
  t.mock.timers.tick(GRACE_MS - 1);
  assert.deepEqual(told, ['wait-hold'], 'not a millisecond early');
  t.mock.timers.tick(1);
  assert.deepEqual(told, ['wait-hold', 'wait-release'], 'told once the grace is out');

  // A release called twice does not take a later hold with it.
  const again = holdWait(MINE, 'pilot');
  release();
  assert.equal(holdsWait(MINE, 'pilot'), true, 'a spent release releases nothing');
  again();
  again();
  t.mock.timers.tick(GRACE_MS);
  assert.deepEqual(told, ['wait-hold', 'wait-release', 'wait-hold', 'wait-release'], 'one notice each way, no underflow');
});

test('hold state is exact in the grace', (t) => {
  const told = ownClock(t);
  const first = holdWait(MINE, 'pilot');
  t.mock.timers.tick(5_000);
  first();
  assert.equal(holdsWait(MINE, 'pilot'), false, 'released at once, though not yet told');
  assert.deepEqual(heldWaits(), {}, 'a key in its grace holds nothing');

  t.mock.timers.tick(1_000);
  const second = holdWait(MINE, 'pilot');
  assert.equal(holdsWait(MINE, 'pilot'), true);
  assert.deepEqual(heldWaits(), { [repoKey(MINE)]: START }, 'a re-hold in the grace keeps the first since');
  second();

  forgetAgents();
  t.mock.timers.tick(GRACE_MS);
  assert.deepEqual(told, ['wait-hold'], 'forgetting the roster drops the grace timer with it');
});

test('a killed agent still leaves', (t) => {
  const told = ownClock(t);
  noteAgent({ agentId: 'killed', agentType: 'pilot:pilot-qa', cwd: MINE });
  assert.ok(repoKey(MINE) in listAgents(START + ROSTER_MS - 1), 'listed one ms before the window closes');
  assert.deepEqual(listAgents(START + ROSTER_MS), {}, 'gone at the window itself');
  t.mock.timers.tick(ROSTER_MS + 1);
  assert.deepEqual(told, ['roster-join', 'roster-leave'], 'and the sweep tells the pages once');
});
