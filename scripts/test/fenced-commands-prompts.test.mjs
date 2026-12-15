/**
 * S8 of fewest-user-steps (spec 8; architecture §5 L9, §6 A8, A9): the prompts that hand the user a
 * command say it goes in a fenced block tagged with its shell, and the wizard teaches a command stage
 * by its four named parts, in order, with one illustration marked as such. The deck refuses what it
 * can (`deck/test/fenced-commands.test.mjs`); questions and chat replies have only this rule (A9).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { flat, read } from './lib/area-file.mjs';
import { pilotProse, sectionOf as pilotSection } from './lib/pilot-prose.mjs';

const WIZARD = 'skills/wizard/SKILL.md';

/** The text under one `### heading`, up to the next heading of any level or the end. */
function subsectionOf(source, heading) {
  const start = source.indexOf(`\n### ${heading}\n`);
  if (start === -1) return '';
  const next = source.slice(start + 1).search(/\n#{1,3} /);
  return source.slice(start, next === -1 ? undefined : start + 1 + next);
}

test("the pilot's Writing to the user puts a command in a fenced block naming its shell", () => {
  const rule = flat(pilotSection('## Writing to the user'));
  assert.match(rule, /fenced block/);
  assert.match(rule, /shell/);
});

test("the pilot's human step holds its command as a code span after a shell word (A8)", () => {
  const steps = flat(pilotProse()).match(/A human step is the last resort[^]*?never a secret's value/)?.[0] ?? '';
  assert.match(steps, /code span/);
  assert.match(steps, /shell/);
});

test("the wizard's stage fields put a command in a fenced block naming its shell", () => {
  const stage = flat(subsectionOf(read(WIZARD), '3. Run the stages, one item at a time'));
  assert.match(stage, /fenced block/);
  assert.match(stage, /shell/);
});

test('a command stage names its four parts in order, and its one illustration is marked', () => {
  const section = subsectionOf(read(WIZARD), 'A command stage');
  assert.notEqual(section, '', 'the wizard has ### A command stage');
  const parts = ['**Title**', '**Block**', '**While it runs**', '**It worked when**'].map((part) => section.indexOf(part));
  assert.ok(parts.every((at) => at !== -1), `every part is named: ${parts}`);
  assert.deepEqual([...parts].sort((a, b) => a - b), parts, 'in order');
  assert.match(flat(section), /illustration only/i);
  assert.equal(section.match(/^```\w+$/gm)?.length, 1, 'one illustration, its fence tagged with its shell');
});
