/**
 * Spec 6 of `docs/design/reports-out-of-start/architecture.md`, on `agents/pilot.md`: the
 * first turn reads the brief open list unwidened, then by id only the threads waiting on the
 * pilot, runs no bare `git worktree list`, and the closing report's `Findings:` reply closes it.
 * Each assert reads one paragraph, so a rewording that keeps the idea there keeps it green.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { threadState } from '../../deck/items.mjs';
import { flat, read } from './lib/area-file.mjs';
import { pilotProse } from './lib/pilot-prose.mjs';

const PILOT = pilotProse();

function paragraphStarting(marker) {
  const para = PILOT.split(/\n\s*\n/).find((p) => p.includes(marker));
  assert.ok(para, `a paragraph holding ${marker}`);
  return flat(para);
}

const FIRST_TURN = paragraphStarting("**On a session's first turn");
const CLOSING = paragraphStarting('The closing report is a `report` item');

test('the first turn reads only what waits', () => {
  assert.match(FIRST_TURN, /brief: true/);
  assert.doesNotMatch(FIRST_TURN, /limit:/, 'the open read passes no limit');
  assert.match(FIRST_TURN, /by `id` only/);
  assert.match(FIRST_TURN, /wait(s|ing) on you/);
});

// resume-handed-needs S4 (spec 3; L3): a reply deck_read handed over before a hand-off reads as
// held, and the resuming pilot reads it by id before acting. The label is the deck's own
// threadState, so a renamed state turns this red rather than leaving the paragraph stale.
test('the first turn names held threads', () => {
  const at = '2026-12-08T10:00:00.000Z';
  const held = threadState({ id: 'itm_held', kind: 'question', title: 't', body: 'b', replies: [{ from: 'user', text: 'go', at, deliveredAt: at }] });
  assert.equal(held, 'the pilot has it', 'a reply handed to the pilot reads as held');
  assert.match(FIRST_TURN, /by `id` only/);
  assert.ok(FIRST_TURN.includes(held), `the first turn's by-id read leaves out "${held}"`);
});

test('no bare worktree listing', () => {
  assert.match(FIRST_TURN, /no bare `git worktree list`/);
});

test('the Findings reply closes the report', () => {
  assert.match(CLOSING, /`Findings:` reply[^.]*closes/);
});
