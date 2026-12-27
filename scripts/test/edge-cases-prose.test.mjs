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
