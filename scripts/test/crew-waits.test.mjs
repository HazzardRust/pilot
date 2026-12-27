/**
 * crew-waits spec 5, L5, L9: a crew agent waits by starting `pilot wait --as <kind>`
 * with `run_in_background`; it never parks inside `deck_wait`, which leaves its
 * frontmatter. Tool lists only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const toolsOf = (source) => /^tools:(.*)$/m.exec(source)?.[1] ?? '';

test('no crew agent is granted deck_wait', () => {
  // The standing lander is a top-level process, not a crew child: its wait is its own `deck_wait` (standing-lander L9, S4).
  const crew = fs.readdirSync(path.join(ROOT, 'agents')).filter((f) => /^pilot-.+\.md$/.test(f) && f !== 'pilot-lander.md');
  assert.ok(crew.length >= 7, `the crew files are found (${crew.length})`);
  for (const file of crew) {
    assert.doesNotMatch(toolsOf(read(`agents/${file}`)), /deck_wait/, `${file} lists no deck_wait (L5)`);
  }
});

test("the teacher's tools: Bash for the wait, still no Write or Edit", () => {
  const teacher = read('agents/pilot-teacher.md');
  assert.match(toolsOf(teacher), /\bBash\b/, 'the teacher has Bash for the wait (L12)');
  assert.doesNotMatch(toolsOf(teacher), /\b(Write|Edit)\b/, 'and still no Write or Edit');
});

test('pilot.md lists no deck_wait', () => {
  assert.doesNotMatch(toolsOf(read('agents/pilot.md')), /deck_wait/, 'deck_wait is out of the pilot frontmatter (L5)');
});
