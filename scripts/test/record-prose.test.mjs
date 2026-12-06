// fundamentalist-evidence S5 (spec 4, 5, 6; L5): the pilot and the co-pilot send the record's new
// fields at step 7 — `principles`, each finding's `source`, and `fixed` or `notFixed` on a kept one —
// and no longer the `kept: ` string form deck/runs.mjs refuses. A field lint, whitespace flattened.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, flat } from './lib/area-file.mjs';
import { pilotProse } from './lib/pilot-prose.mjs';

function section(rel, heading, next) {
  const text = rel === 'agents/pilot.md' ? pilotProse() : read(rel);
  const start = text.indexOf(heading);
  assert.ok(start >= 0, `${rel} must carry ${heading}`);
  const end = text.indexOf(next, start + heading.length);
  return flat(text.slice(start, end < 0 ? undefined : end));
}

const crew = {
  'agents/pilot.md step 7': () => section('agents/pilot.md', '### 7. Feature-level principles review and fix round, once, AFK', '\n### 8.'),
  'agents/pilot-co-pilot.md': () => flat(read('agents/pilot-co-pilot.md')),
};

test('the crew sends the new fields', () => {
  for (const [where, text] of Object.entries(crew)) {
    const body = text();
    assert.match(body, /`principles`/, `${where} sends principles`);
    assert.match(body, /\{ran: false, why\}/, `${where} sends a pass that did not run`);
    assert.match(body, /`source`/, `${where} gives each finding its source`);
    assert.match(body, /`fixed: <sha>`/, `${where} marks a fixed finding`);
    assert.match(body, /`notFixed: <why>`/, `${where} marks an unfixed one`);
    assert.doesNotMatch(body, /`kept: /, `${where} still writes the kept: string form`);
  }
});
