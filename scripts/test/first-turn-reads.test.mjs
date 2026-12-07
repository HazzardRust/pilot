/**
 * Spec 6 of `docs/design/reports-out-of-start/architecture.md`, on `agents/pilot.md`: the
 * first turn reads the brief open list unwidened, then by id only the threads waiting on the
 * pilot, runs no bare `git worktree list`, and the closing report's `Findings:` reply closes it.
 * Each assert reads one paragraph, so a rewording that keeps the idea there keeps it green.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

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

test('no bare worktree listing', () => {
  assert.match(FIRST_TURN, /no bare `git worktree list`/);
});

test('the Findings reply closes the report', () => {
  assert.match(CLOSING, /`Findings:` reply[^.]*closes/);
});
