/**
 * fundamentalist-extensibility S1 (spec 1-4): lint that the fundamentalist's judgement pass
 * carries extensibility as principle 6, right after principle 5, that an extensibility finding
 * names the future change it would cost, that principle 5 still leaves whole-system scalability
 * with the architect, and that the agent description lists extensibility. Each pin reads one
 * numbered item or field, never the file at large, so a concept moved elsewhere turns it red.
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

test('principle 6 is extensibility', () => {
  assert.match(principles.get(5) ?? '', /^\*\*Efficiency, performance and scalability of the code path\.\*\*/, 'principle 5 is not efficiency, performance and scalability of the code path');
  const sixth = principles.get(6);
  assert.ok(sixth, 'the judgement pass has no principle 6');
  assert.match(sixth, /^\*\*Extensibility\.\*\*/, 'principle 6 is not extensibility');
  assert.match(sixth, /\bseams?\b/, 'principle 6 never asks for a seam where the next change lands');
  assert.match(sixth, /\bYAGNI\b/, 'principle 6 is not weighed against YAGNI');
  assert.match(sixth, /\bten times\b/, 'principle 6 never asks what fails at ten times the load');
});

test('an extensibility finding names its future change', () => {
  const findings = report.get(4) ?? '';
  assert.match(findings, /findings table/, 'report item 4 is not the findings table');
  assert.match(findings, /extensibility[^.]*future change/i, 'report item 4 never asks an extensibility finding for its future change');
});

test('principle 5 keeps scalability with the architect', () => {
  assert.match(principles.get(5) ?? '', /the architect owns at Gate 1/, 'principle 5 no longer leaves whole-system scalability with the architect at Gate 1');
});

test('the description names extensibility', () => {
  assert.match(fieldOf(source, 'description') ?? '', /\bextensibility\b/i, 'the description does not list extensibility');
});
