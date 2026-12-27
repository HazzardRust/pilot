// The yellow co-pilot: what the pilot can spawn, the co-pilot's tools and permission mode, and
// the states its steps move through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { frontmatterOf } from './lib/area-file.mjs';
import { pilotProse } from './lib/pilot-prose.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CO_PILOT = path.join(ROOT, 'agents', 'pilot-co-pilot.md');

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const field = (source, name) => frontmatterOf(source).match(new RegExp(`^${name}: (.*)$`, 'm'))?.[1] ?? '';
const pilot = () => pilotProse();

// lint: the Agent(...) list and the co-pilot file exist
test('the pilot can spawn the co-pilot', () => {
  const spawnable = field(pilot(), 'tools').match(/Agent\(([^)]*)\)/)?.[1].split(',').map((entry) => entry.trim()) ?? [];
  assert.ok(spawnable.includes('pilot:pilot-co-pilot'), "pilot.md's Agent(...) list has no pilot:pilot-co-pilot");
  assert.ok(fs.existsSync(CO_PILOT), 'agents/pilot-co-pilot.md does not ship');
  assert.equal(field(read(CO_PILOT), 'name'), 'pilot-co-pilot');
});

test('the co-pilot has a tools field with deck_status and without deck_ticket', () => {
  const source = read(CO_PILOT);
  assert.ok(field(source, 'tools'), 'agents/pilot-co-pilot.md has no tools field');
  assert.doesNotMatch(field(source, 'tools'), /deck_ticket/, 'main calls deck_ticket, never the co-pilot'); // lint: the co-pilot never moves a ticket
  assert.match(field(source, 'tools'), /mcp__plugin_pilot_deck__deck_status/, 'the co-pilot writes its rows'); // lint: the tool the rows need is granted
});

test("the co-pilot's lane is dontAsk", () => {
  assert.equal(field(read(CO_PILOT), 'permissionMode'), 'dontAsk');
});

test('the pilot never lists itself as its successor-spawner: a co-pilot spawns no co-pilot', () => {
  assert.doesNotMatch(field(read(CO_PILOT), 'tools'), /pilot:pilot-co-pilot/, 'a co-pilot never spawns its own successor'); // lint: tools field
});

test('the deck knows every state the co-pilot moves through', async () => {
  const { phaseOf } = await import('../../deck/status.mjs');
  for (const state of ['implementing', 'pushed <sha7>', 'integrated', 'fixing', 'in QA']) {
    assert.ok(phaseOf(state), `\`${state}\` is a state phaseOf does not know`);
  }
});
