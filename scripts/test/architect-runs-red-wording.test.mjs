// architect-runs-red S4 (spec 1, 2, 3, 4, 6, 7; L2-L5, A1, A2; ADR 0169): the pilot runs no git after the hand-back,
// and the architect, who sends `deck_status` itself, is granted the tool. Only a command's absence and a field are tested.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fieldOf, read } from './lib/area-file.mjs';

test('the architect is granted deck_status', () => {
  // lint: the architect's tools field lists deck_status
  const architect = read('agents/pilot-architect.md');
  assert.ok(fieldOf(architect, 'tools').split(',').map((tool) => tool.trim()).includes('mcp__plugin_pilot_deck__deck_status'), 'tools: grants deck_status');
});
