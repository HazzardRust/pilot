/**
 * The implementer's review step verifies each blocking row in a fresh context before it
 * fixes or argues it (spec 11, 14; architecture A1). A CRITICAL or HIGH row goes to one
 * validator of the same reviewer type, briefed with the code-review contract's `## Verify`,
 * at most 3 per slice; a refuted row is dropped and the report counts it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

const reviewParagraph = () => {
  const text = read('agents/pilot-implementer.md');
  const start = text.indexOf('\nThen a fresh-context review');
  assert.ok(start >= 0, 'the review paragraph exists');
  const end = text.indexOf('\n## ', start);
  assert.ok(end > start, 'the review paragraph ends at the next heading');
  return text.slice(start, end);
};

test('the review step verifies blocking rows', () => {
  // lint: the paragraph names the contract section, the cap and the report line
  const p = reviewParagraph();
  assert.ok(p.includes('`## Verify`'), 'names the contract section `## Verify`');
  assert.match(p, /\b(3|three)\b/, 'states the cap of 3 validators');
  assert.ok(p.includes('`Refuted: <n> of <m> blocking`'), 'names the report line');
});

test('no slice spawns the bug finder (S15, spec 12: the sweep moved to step 7)', () => {
  // lint: the implementer's review paragraph and its child types do not name `pilot:bug-finder`
  const p = reviewParagraph();
  assert.ok(!p.includes('pilot:bug-finder'), 'the review paragraph names `pilot:bug-finder`');
  assert.doesNotMatch(p, /bug finder/i, 'the review paragraph speaks of a bug finder');
  const types = p.slice(p.indexOf('only these types'));
  assert.ok(types.includes('`pilot:silent-failure-hunter`'), 'the child types list is found');
});

const section = (text, from, to) => {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `${from} exists`);
  return text.slice(start, text.indexOf(to, start + 1));
};

test('step 7 sweeps with the bug finder and its validators (S15, spec 12)', () => {
  // lint: step 7 spawns `pilot:bug-finder` beside the fundamentalist, validates its blocking rows, and the co-pilot may spawn it
  const step7 = section(read('skills/pilot-concluding/SKILL.md'), '### 7.', '### 8.').replace(/\s+/g, ' ');
  assert.ok(step7.includes('`pilot:bug-finder`'), 'step 7 names `pilot:bug-finder`');
  // no `#` here: integrate-base.test.mjs cuts step 7 at the first one
  assert.ok(step7.includes('`Verify` section'), 'its validators are briefed with the contract\'s `Verify` section');
  assert.match(step7, /at most 3/, 'states the cap of 3 validators');
  assert.ok(step7.includes('`Refuted: <why>`'), 'a row is dropped only on `Refuted: <why>`');
  assert.ok(step7.includes('`Review:`'), 'step 7 names the sweep\'s `Review:` rows');
  const coPilot = read('agents/pilot-co-pilot.md').replace(/\s+/g, ' ');
  assert.match(coPilot, /last `integrated[^.]*spawn `pilot-fundamentalist`, `pilot:bug-finder`/, 'the co-pilot spawns the sweep with the fundamentalist');
});

test('QA carries the sweep\'s Review: rows on its feature-review commit (S15, A10)', () => {
  // lint: QA's Fixes section puts the pilot's `Review:` rows on `fix(<slug>): feature review`, empty when nothing is kept
  const fixes = section(read('agents/pilot-qa.md'), '\n## Fixes\n', '\n## ').replace(/\s+/g, ' ');
  assert.ok(fixes.includes('`fix(<slug>): feature review`'), 'names the feature-review commit');
  assert.ok(fixes.includes('`Review:`'), 'names the `Review:` rows');
  assert.ok(fixes.includes('`--allow-empty`'), 'the commit may be empty');
});

test('the implementer writes one row per spawn (S13, spec 15)', () => {
  // lint: the report section names the count row grammar, and no per-finding `none` row
  const text = read('agents/pilot-implementer.md');
  const start = text.indexOf('\n## Report\n');
  assert.ok(start >= 0, 'the report section exists');
  const report = text.slice(start, text.indexOf('\n## ', start + 1));
  assert.ok(
    report.includes('`Review: <reviewer> <agentId> <C>/<H>/<M>/<L>/<P> <confirmed> <refuted> <fixed> <argued>`'),
    'names the Review: count row grammar',
  );
  assert.doesNotMatch(report, /`Review: <reviewer> <agentId> none/, 'names no none row');
  assert.doesNotMatch(report, /<file:line\|->/, 'names no per-finding file:line');
  assert.doesNotMatch(report, /past \d+ recorded lines/, 'names no past-cap count (A7 fell away)');
  // QA-F1: a bare `typescript-reviewer` split one reviewer into two rows of review-stats.
  assert.ok(report.includes('`<reviewer>` the subagent type as spawned (`pilot:typescript-reviewer`)'), 'names the reviewer as its subagent type');
});

test('the validator is no new agent type', () => {
  // lint: no validator agent is named among the child types
  assert.doesNotMatch(reviewParagraph(), /pilot:[\w-]*validat/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'agents', 'validator.md')), 'no validator agent file');
});
