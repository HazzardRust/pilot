// gate2-frees-lane S9 (spec 5, 6; L2-L7, A1, A2): the pilot's and QA's prose name the new order. The press frees
// the lane and the deck lands it, the deck writes the report and its `report due` takes a `Findings:` reply, and a
// conflict gets `Resolving`, a resolver in `conflict.dir`, a fresh reviewer and `Land again`. lander S1 (spec 1; L2): that
// resolver is one spawn of `pilot-lander` with the gate2's id, and the lander says `Resolving` and `Land again`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pilotProse } from './lib/pilot-prose.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

test('the pilot does not run the landing wait', () => {
  // lint: the pilot never runs `pilot landing` in the background
  assert.doesNotMatch(flat(pilotProse()), /run[^.]*`pilot landing[^.]*background/, 'the pilot no longer runs the landing wait');
});

// lander S10 (spec 8; L12): the lander prunes and hands back; the pilot prunes nothing and quotes its line.
test('the pilot no longer prunes', () => {
  const pilot = pilotProse();
  // lint: the pilot runs neither prune command
  assert.doesNotMatch(pilot, /pilot branches prune|pilot worktrees prune/, 'agents/pilot.md still prunes');
});
