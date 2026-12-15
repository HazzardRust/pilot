/**
 * One label list (plain-words S4, behaviour 1): the deck's `ANSWER_PARTS` and the plain-words
 * skill's § Gate 2 name the same five parts in the same order, so a writer who follows the
 * skill writes the answer the deck checks. A structural lint: the bullets that open with a
 * backticked label, not the section's wording.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ANSWER_PARTS } from '../../deck/gate2-answer.mjs';
import { read, sectionOf } from './lib/area-file.mjs';

/** The labels the section's bullets open with, in order: `- \`Label:\` …`. */
const bulletLabels = (section) => [...section.matchAll(/^- `([^`]+:)`/gm)].map((match) => match[1]);

test("the plain-words skill's Gate 2 bullets name ANSWER_PARTS, in order", () => {
  const section = sectionOf(read('skills/plain-words/SKILL.md'), 'Gate 2');
  assert.notEqual(section, '', 'skills/plain-words/SKILL.md has no "## Gate 2" section');
  // lint: one bullet per answer part, in the deck's order
  assert.deepEqual(bulletLabels(section), [...ANSWER_PARTS]);
});
