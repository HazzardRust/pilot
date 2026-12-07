// report-record S4 (spec 6, 8; L4, A3): the pilot's "Ending a run" says the closing report is a
// record. Each pin holds one fact, so the clause can be reworded while its facts and ADR 0148 stay.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, sectionOf, flat } from './lib/area-file.mjs';
import { pilotProse } from './lib/pilot-prose.mjs';

function ending() {
  const section = sectionOf(pilotProse(), 'Ending a run');
  assert.ok(section, 'agents/pilot.md must still carry "Ending a run"');
  return flat(section);
}

test('the friction section is not picked by a reply', () => {
  // lint: the closing report never has the user pick friction from it
  assert.doesNotMatch(ending(), /for the user to pick from/i, 'the friction section is still picked from the report');
});
