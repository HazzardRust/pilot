/**
 * The edge-case search in the crew's prose (edge-cases-in-plans S4, spec 1, 6, 7; L5).
 * Structural pins only: a heading, a path or an id the agent acts on, never a sentence's wording.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from '../edge-cases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILL = 'skills/edge-cases/SKILL.md';

/** A file's text with CRLF folded: git checks these out with CRLF on Windows. */
const text = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

/** The body of a `## <name>` section, to the next `## ` heading. */
const section = (markdown, name) => {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line.trim() === `## ${name}`);
  if (start === -1) return null;
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  return lines.slice(start + 1, end === -1 ? lines.length : end).join('\n');
};

/** How many times `needle` occurs in `hay`, case folded. */
const count = (hay, needle) => hay.toLowerCase().split(needle.toLowerCase()).length - 1;

test('the skill names every category once under ## Categories', () => {
  const categories = section(text(SKILL), 'Categories');
  assert.ok(categories, `${SKILL} has a ## Categories section`);
  assert.equal(CATEGORIES.length, 8);
  for (const name of CATEGORIES) assert.equal(count(categories, name), 1, `"${name}" is named once under ## Categories`);
});

test('the skill carries the row, the None found line and the worked case', () => {
  const skill = text(SKILL);
  for (const name of ['The row', 'None found', 'Worked case: several sessions, several decks']) {
    assert.ok(section(skill, name) !== null, `${SKILL} has a ## ${name} section`);
  }
  assert.match(section(skill, 'The row'), /\| # \| Spec \| Category \| Case \| Where it shows \| What it says \| What they can do next \| Slice \| Evidence \|/);
});

test('the directives point at the skill and copy no category list', () => {
  const architect = text('agents/pilot-architect.md');
  assert.ok(architect.includes(SKILL), `the architect names ${SKILL}`);
  assert.ok(architect.includes('### 2.1 Edge cases'), 'the architect names the §2.1 heading');
  const qa = text('agents/pilot-qa.md');
  assert.ok(qa.includes('E<n>'), 'QA reports an E<n> row per edge case');
  for (const [rel, body] of [['agents/pilot-architect.md', architect], ['agents/pilot-qa.md', qa]]) {
    // Only the multi-word names: "empty" and "repeated" are common words a directive may use for itself.
    for (const name of CATEGORIES.filter((c) => c.includes(' '))) {
      assert.equal(count(body, name), 0, `${rel} copies the category "${name}"; it lives in ${SKILL}`);
    }
  }
});
