#!/usr/bin/env node
/**
 * idle-listen S4 (spec 4; L1, L4): the SessionStart lane leaves an open hand-off whose idle stamp stands, so
 * the clear that lets an idle session go starts it empty: no notice, and no lane marker for the look to find.
 *
 * Each test runs the hook against a real deck on a port the system hands out, in a scratch store
 * (`PILOT_DECK_DIR`, set by `deckOnAPort`) and a scratch home, never the user's.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const lane = require('../session-handoff.js');

/** A home and a repository of this test's own; the environment it changes restored after. */
function scratch(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-idle-home-'));
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-idle-repo-'));
  const before = {
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    PILOT_DECK_PORT: process.env.PILOT_DECK_PORT,
    CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR,
  };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  delete process.env.CLAUDE_PROJECT_DIR;
  t.after(function () {
    for (const name of Object.keys(before)) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(repo, { recursive: true, force: true });
  });
  return repo;
}

/** A real deck on a port with one hand-off posted from a scratch repository. */
async function aHandoff(t) {
  await import('../../deck/test/no-open.mjs');
  const utils = await import('../../deck/testUtils.mjs');
  const store = await import('../../deck/store.mjs');
  const claims = await import('../../deck/run-claim.mjs');
  const base = await utils.deckOnAPort(t);
  const repo = scratch(t);
  process.env.PILOT_DECK_PORT = new URL(base).port;
  const stash = store.postItem({ kind: 'handoff', title: 'Handoff', body: 'At the mark.', repo: repo });
  return { repo: repo, id: stash.id, claims: claims };
}

function starting(repo) {
  return {
    session_id: '2600840c-2a13-45b7-87fc-00000000idle',
    transcript_path: path.join(os.tmpdir(), 'transcript.jsonl'),
    cwd: repo,
    hook_event_name: 'SessionStart',
    source: 'clear',
  };
}

test('the lane leaves an idle hand-off', async function (t) {
  const h = await aHandoff(t);
  h.claims.markIdleHandoff(h.id); // what `pilot handoff --idle` leaves

  const answer = await lane.run(starting(h.repo));

  assert.strictEqual(answer?.payload?.hookSpecificOutput?.additionalContext, undefined, 'no notice');
  assert.strictEqual(h.claims.laneMarked(h.id), false, 'no lane marker');

  // The same hand-off once its stamp is gone (the wake's `unmarkIdleHandoff`) is handed as any other.
  h.claims.unmarkIdleHandoff(h.id);
  const woken = await lane.run(starting(h.repo));
  assert.ok(woken.payload.hookSpecificOutput.additionalContext.includes('--- end ' + h.id + ' ---'), 'handed once not idle');
  assert.strictEqual(h.claims.laneMarked(h.id), true, 'marked once handed');
});
