/** The ticket-making skill can be invoked by name, and pilot.md points at it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkReferences, pluginRootPaths } from '../check-references.mjs';
import { frontmatterOf } from './lib/area-file.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILL_REL = 'skills/ticket-making/SKILL.md';

/** Normalised to LF: git checks these out with CRLF on Windows. */
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

test('the skill exists with name ticket-making, no provenance header, and pilot.md references it', () => {
  const skill = read(SKILL_REL);
  const front = frontmatterOf(skill);

  assert.ok(front, 'the skill opens with frontmatter'); // lint: frontmatter exists
  assert.match(front, /^name: ticket-making$/m); // lint: the name field exists
  assert.doesNotMatch(skill, /<!--\s*provenance/, 'the skill is own work and carries no provenance header'); // lint: no provenance header

  const fromPilot = pluginRootPaths(ROOT, ['agents/pilot.md']).filter((ref) => ref.target === SKILL_REL);
  assert.equal(fromPilot.length, 1, 'agents/pilot.md names the skill by its plugin-root path once'); // lint: the reference resolves
  assert.deepEqual(checkReferences(ROOT, ['agents/pilot.md', 'skills/ticket-making']).failures, []);
});
