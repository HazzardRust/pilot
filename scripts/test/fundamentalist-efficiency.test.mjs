/**
 * api-design-skill S3 (spec 9): lint that the fundamentalist's goal names efficiency and
 * performance beside longevity, that principle 5 is efficiency, performance and scalability of
 * the code path while whole-system scalability stays the architect's at Gate 1, that report
 * item 4 asks an efficiency or performance row for a count, and that the description names
 * both. Each pin reads one section, numbered item or field, never the file at large.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fieldOf, flat, read, sectionOf } from './lib/area-file.mjs';

const source = read('agents/pilot-fundamentalist.md');

/** The numbered items of a section as one-line strings, keyed by their number. */
function itemsOf(section) {
  const items = new Map();
  for (const match of section.matchAll(/^(\d+)\. ([\s\S]*?)(?=^\d+\. |^\S|(?![\s\S]))/gm)) {
    items.set(Number(match[1]), flat(match[2]).trim());
  }
  return items;
}

const principles = itemsOf(sectionOf(source, 'The judgement pass: principles'));
const report = itemsOf(sectionOf(source, 'Report'));

test('the goal names efficiency and performance', () => {
  const goal = flat(sectionOf(source, 'Why this step exists'));
  assert.match(goal, /\blongevity\b/i, 'the goal no longer names longevity');
  assert.match(goal, /\befficiency\b/i, 'the goal does not name efficiency');
  assert.match(goal, /\bperformance\b/i, 'the goal does not name performance');
});

test('principle 5 is efficiency and performance', () => {
  const fifth = principles.get(5) ?? '';
  assert.match(fifth, /^\*\*Efficiency, performance and scalability of the code path\.\*\*/, 'principle 5 is not efficiency, performance and scalability of the code path');
  assert.match(fifth, /calls per job/, 'principle 5 never counts calls per job');
  assert.match(fifth, /items[^.]*per response/, 'principle 5 never counts items per response');
  assert.match(fifth, /the architect owns at Gate 1/, 'principle 5 no longer leaves whole-system scalability with the architect at Gate 1');
  assert.equal(principles.size, 6, 'the judgement pass no longer has exactly six principles');
});

test('an efficiency finding carries a count', () => {
  const findings = report.get(4) ?? '';
  assert.match(findings, /^A findings table: surface \(/, 'report item 4 no longer opens with the surface column');
  assert.match(findings, /efficiency or performance row[^.]*\bcount\b/i, 'report item 4 never asks an efficiency or performance row for its count');
});

test('the description names efficiency and performance', () => {
  const description = fieldOf(source, 'description') ?? '';
  assert.match(description, /\befficiency\b/i, 'the description does not name efficiency');
  assert.match(description, /\bperformance\b/i, 'the description does not name performance');
});
