#!/usr/bin/env node
/**
 * idle-listen S2 (spec 2, L8): the Stop hook holds an idle pilot whose repository has no wait parked before the
 * let-go time, re-reading once after 3 s so a background wait started in the same turn has time to park; a wait
 * that parks passes, and past the let-go time the turn ends.
 *
 * `run` against a real deck on a port the system hands out, never 4321, in a scratch store. The parked wait is
 * the daemon's own registry (`holdWait`), the one `deck_wait` holds while it parks.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const deck = require('../lib/deck.js');
const stopGate = require('../stop-gate.js');

const REASON = 'idle: no pilot wait is listening; start one background `pilot wait`';
const HOUR = 60 * 60_000;

/** A deck of its own with one item of activity in `repo`, `ago` ms old, and a session on it. */
async function idleRepo(t, session, ago) {
  await import('../../deck/test/no-open.mjs');
  const utils = await import('../../deck/testUtils.mjs');
  const base = await utils.deckOnAPort(t);
  const before = { PILOT_DECK_PORT: process.env.PILOT_DECK_PORT, CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR };
  process.env.PILOT_DECK_PORT = new URL(base).port;
  delete process.env.CLAUDE_PROJECT_DIR; // the hook reads the payload's cwd
  t.after(function () {
    for (const name of Object.keys(before)) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  });
  const repo = path.resolve('D:/work/idle');
  // No `recommended`: an old question with one would have its default taken, which is fresh activity.
  utils.postStored({ kind: 'question', title: 'Which store?', body: 'A or B', repo: repo, postedAt: new Date(Date.now() - ago).toISOString() });
  deck.startState(session, 0);
  return repo;
}

const stop = function (session, repo) {
  return stopGate.run({ session_id: session, cwd: repo, hook_event_name: 'Stop', stop_hook_active: false });
};

test('an idle pilot with no wait is held', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c1';
  const repo = await idleRepo(t, session, 0);
  assert.deepStrictEqual(await stop(session, repo), { decision: 'block', reason: REASON });
});

test('a parked wait passes', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c2';
  const repo = await idleRepo(t, session, 0);
  const agents = await import('../../deck/agents.mjs');
  let release = null;
  // Started in the same turn: it parks a second after the turn ends, inside the 3 s re-read.
  const parking = setTimeout(function () { release = agents.holdWait(repo, 'pilot'); }, 1000);
  t.after(function () { clearTimeout(parking); if (release) release(); });
  assert.strictEqual(await stop(session, repo), null);
  assert.ok(release, 'the wait parked during the stop');
});

test('past the let-go time passes', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c3';
  const repo = await idleRepo(t, session, 2 * HOUR);
  assert.strictEqual(await stop(session, repo), null);
});
