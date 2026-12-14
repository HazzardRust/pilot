#!/usr/bin/env node
/**
 * standing-lander S5 (S2's live run): the Stop hook's idle hold is the pilot's (pinned in
 * stop-gate-idle-listen.test.js), so the headless lander the deck starts with `PILOT_LANDER=1` is let go, where it
 * was told to start a `pilot wait` as if it were the pilot. Against a real deck on a system port, never 4321.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const deck = require('../lib/deck.js');
const stopGate = require('../stop-gate.js');

test('the lander is never held', async function (t) {
  await import('../../deck/test/no-open.mjs');
  const utils = await import('../../deck/testUtils.mjs');
  const base = await utils.deckOnAPort(t);
  const names = ['PILOT_DECK_PORT', 'CLAUDE_PROJECT_DIR', 'PILOT_LANDER'];
  const before = names.map(function (name) { return process.env[name]; });
  t.after(function () {
    names.forEach(function (name, i) {
      if (before[i] === undefined) delete process.env[name];
      else process.env[name] = before[i];
    });
  });
  process.env.PILOT_DECK_PORT = new URL(base).port;
  delete process.env.CLAUDE_PROJECT_DIR; // the hook reads the payload's cwd
  process.env.PILOT_LANDER = '1';

  // What holds an idle pilot: fresh activity in its repository and a session on the deck.
  const repo = path.resolve('D:/work/lander-idle');
  utils.postStored({ kind: 'question', title: 'Which store?', body: 'A or B', repo: repo, postedAt: new Date().toISOString() });
  const session = '0123a0b2-0000-4000-8000-0000000005a2';
  deck.startState(session, 0);

  assert.strictEqual(await stopGate.run({ session_id: session, cwd: repo, hook_event_name: 'Stop', stop_hook_active: false }), null);
});
