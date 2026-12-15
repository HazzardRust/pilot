/**
 * edge-cases-in-plans S1 (spec 2, 4; L3-L4, L7): the grammar of `### 2.1 Edge cases`. Every
 * fixture is this run's own architecture.md, read from disk, with one gap put in it; every test
 * goes through `edgeCaseGaps`, `edgeCaseIds` or `edgeCaseRows`, never the table reader behind them.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, edgeCaseGaps, edgeCaseIds, edgeCaseRows } from '../edge-cases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PLAN = fs.readFileSync(path.join(ROOT, 'docs/design/edge-cases-in-plans/architecture.md'), 'utf8');

/** The plan with `from` replaced by `to` once; throws when `from` is not in it, so a fixture never silently stays whole. */
function withEdit(from, to, plan = PLAN) {
  assert.ok(plan.includes(from), `fixture text not in the plan: ${from}`);
  return plan.replace(from, to);
}
const E3 = '| E3 | 4 | unsupported input | A row naming S9 when §8 has S1-S7 | same | `E3: S9 is not a slice in §8` | name a slice that builds it | S1 | test |';
const onlyGap = (markdown, ...words) => {
  const gaps = edgeCaseGaps(markdown);
  assert.equal(gaps.length, 1, `one gap expected, got ${JSON.stringify(gaps)}`);
  for (const word of words) assert.ok(gaps[0].includes(word), `${JSON.stringify(gaps[0])} names ${word}`);
};

test('an empty feedback cell is named', () => {
  onlyGap(withEdit(E3, E3.replace('`E3: S9 is not a slice in §8`', '')), 'E3', 'What it says');
  onlyGap(withEdit(E3, E3.replace('| same |', '|  |')), 'E3', 'Where it shows');
  onlyGap(withEdit(E3, E3.replace('name a slice that builds it', ' \t ')), 'E3', 'What they can do next');
});

test('evidence and slice are required', () => {
  const E2 = '| E2 | 4 | unsupported input | A row whose evidence is `read` or blank | same | `E3: evidence is test or look` | name a test or a look | S1 | test |';
  onlyGap(withEdit(E2, E2.replace(/\| test \|$/, '| read |')), 'E2', 'Evidence', 'read');
  onlyGap(withEdit(E2, E2.replace(/\| test \|$/, '|  |')), 'E2', 'Evidence');
  onlyGap(withEdit(E3, E3.replace('| S1 | test |', '|  | test |')), 'E3', 'Slice');
  onlyGap(withEdit(E3, E3.replace('| S1 | test |', '| S9 | test |')), 'E3', 'S9');
  onlyGap(withEdit('| E6 | 4 | repeated |', '| E5 | 4 | repeated |'), 'E5', 'twice');

  const table = PLAN.slice(PLAN.indexOf('| # | Spec | Category |'), PLAN.indexOf('| E16 |'));
  const fenced = withEdit(table, `\`\`\`\n${table}`, withEdit('\n\nNone found:', '\n```\n\nNone found:'));
  assert.deepEqual(edgeCaseIds(fenced), [], 'a fenced table is read as none');
  assert.ok(edgeCaseGaps(fenced).some((gap) => gap.includes('spec 2')), 'its rows cover nothing');

  onlyGap(withEdit(/^None found:.*\n/m.exec(PLAN)[0], '', fenced), '2.1 Edge cases');
  onlyGap(withEdit(PLAN.slice(PLAN.indexOf('### 2.1'), PLAN.indexOf('## 3.')), ''), '2.1 Edge cases');
});

test('None found covers a quiet line', () => {
  assert.deepEqual(edgeCaseGaps(PLAN), []);
  onlyGap(withEdit('None found: 1, 3, 7, 11, 12, 13,', 'None found: 1, 3, 7, 11, 13,'), 'spec 12');
  assert.deepEqual(edgeCaseGaps(withEdit('None found: 1, 3, 7, 11, 12, 13,', 'None found: 1, 3, 7, 11-13,')), [], 'a range counts');
});

test("the plan's rows are read in order with their cells", () => {
  assert.deepEqual(edgeCaseIds(PLAN), Array.from({ length: 16 }, (_, i) => `E${i + 1}`));
  const e1 = edgeCaseRows(PLAN)[0];
  assert.deepEqual(
    { ...e1, line: undefined },
    {
      id: 'E1',
      spec: ['2'],
      category: 'empty',
      where: "check-slices output; the deck's gate1 refusal",
      says: '`E3: "What it says" is empty`',
      next: 'fill the cell, commit, post again',
      slices: ['S1', 'S2'],
      evidence: 'test',
      line: undefined,
    },
  );
  assert.equal(e1.line, PLAN.split('\n').findIndex((line) => line.startsWith('| E1 |')) + 1);
  assert.equal(CATEGORIES.length, 8);
});
