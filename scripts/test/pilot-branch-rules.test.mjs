/**
 * S5 of pilot-branch: the pilot's prompt cuts and lands by the pilot branch and names the
 * merge order (spec 2, 3, 4, 5; L5, L14, L15, L20, L23). Only lints stay (ADR 0180): the
 * retired merge, ready and landing steps stay out of the real `agents/pilot.md`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pilotProse } from './lib/pilot-prose.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const flat = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\s+/g, ' ');
const pilot = pilotProse().replace(/\s+/g, ' ');
/** The text from one heading to the next heading of any level. */
const section = (heading) => {
  const start = pilot.indexOf(heading);
  assert.ok(start >= 0, `agents/pilot.md has "${heading}"`);
  const end = pilot.slice(start + heading.length).search(/ #{2,3} /);
  return pilot.slice(start, end < 0 ? undefined : start + heading.length + end);
};

test('step 9 runs neither pilot landing nor pilot land, and nothing lets the pilot merge', () => {
  // lint: forbidden patterns
  const step9 = section('### 9. Gate 2 and ready');
  assert.doesNotMatch(step9, /`pilot land`/, 'the pilot never runs pilot land (gate2-lands L7)');
  assert.doesNotMatch(pilot, /standing rule/, 'no standing rule lets the pilot merge (L23)');
  assert.doesNotMatch(pilot, /gh pr merge/);
});

test('pilot.md writes no Stands on line', () => {
  // lint: forbidden patterns, the stacked-PR line and exit code
  assert.doesNotMatch(pilot, /Stands on/);
  assert.doesNotMatch(pilot, /exit 3/, 'base and integrate no longer exit 3 for a stack');
});

// lander S10 (spec 4; seam from S7): the page offers no second Sign off.
test('step 9 offers no second Sign off', () => {
  // lint: forbidden patterns
  const step9 = section('### 9. Gate 2 and ready');
  assert.doesNotMatch(step9, /offers Sign off again/, 'after S7 the page offers no second Sign off');
  assert.doesNotMatch(step9, /`pilot land`/);
});

test('the merge-conflict skill has its row', () => {
  // lint: the methodology table's resolving-merge-conflicts row exists
  assert.match(pilot, /\| `resolving-merge-conflicts` \|/, 'L8');
});

// pilot-branch-merge S1 (spec 1-3; L2, L3): out-of-run work reaches the pilot branch by a PR
// the user merges, or by a ticket; the sentence names no merge command (the test above).
test('the pilot hands out-of-run work to the user', () => {
  // lint: the shape-of-a-run section carries the out-of-run rule's four facts
  const rule = section('## The shape of a run').match(/[^.]*outside any run[^.]*\./)?.[0];
  assert.ok(rule, 'names work from outside a run');
  assert.match(rule, /PR to the pilot branch/, 'its PR targets the pilot branch');
  assert.match(rule, /merge[^.]*the user/, 'the merge is the user\'s, never the pilot\'s');
  assert.match(rule, /ticket/, 'a ticket is the reviewed route');
});

// Test 5 of the slice, "the pilot prompt stays inside its measured budget", is the existing
// pin in measure-prompt.test.mjs, which S5 lowers to its measured figure; one pin, not two.
