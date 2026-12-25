/**
 * edge-cases-in-plans S1 (spec 2, 4; L3-L4, L7): the grammar of `### 2.1 Edge cases`. Each gap
 * fixture is one small plan with one gap put in it; a copy of that run's own architecture.md is read only to
 * show a real plan has none. Every test goes through `edgeCaseGaps`, `edgeCaseIds` or `edgeCaseRows`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, edgeCaseGaps, edgeCaseIds, edgeCaseRows } from '../edge-cases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PLAN = fs.readFileSync(path.join(ROOT, 'scripts/test/fixtures/edge-cases-plan.md'), 'utf8');

const HEAD = '| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |';
const RULE = '| --- | --- | --- | --- | --- | --- | --- | --- | --- |';
const ROWS = {
  E1: '| E1 | 1 | empty | no ticket | the rail | nothing waits | post a ticket | S1 | test |',
  E2: '| E2 | 1, 2 | repeated | the same ticket twice | the log | `already paused` | carry on | S1, S2 | look |',
  E3: '| E3 | 2 | failure halfway | the clock stops | the status line | the clock is down | restart it | S2 | test |',
};
/** A plan with spec lines 1-3, §8 slices S1-S2, the rows given and a None found line for 3. */
function plan({ rows = Object.values(ROWS), none = 'None found: 3; categories tried: empty.', table = true } = {}) {
  return [
    '# t', '', '## 2. Spec', '',
    '| # | Behaviour | Bar |', '| --- | --- | --- |',
    '| 1 | A ticket pauses after 20 minutes. | test |',
    '| 2 | The lane takes 1 of 2 tickets. | test |',
    '| 3 | The skill names 8 categories. | read |', '',
    '### 2.1 Edge cases', '',
    ...(table ? [HEAD, RULE, ...rows, ''] : []),
    ...(none ? [none, ''] : []),
    '## 8. Slices', '', '| Slice | Spec |', '| --- | --- |', '| S1 pause | 1 |', '| S2 lane | 2 |', '',
  ].join('\n');
}
const withRow = (id, from, to) => plan({ rows: Object.values({ ...ROWS, [id]: ROWS[id].replace(from, to) }) });
const onlyGap = (markdown, ...words) => {
  const gaps = edgeCaseGaps(markdown);
  assert.equal(gaps.length, 1, `one gap expected, got ${JSON.stringify(gaps)}`);
  for (const word of words) assert.ok(gaps[0].includes(word), `${JSON.stringify(gaps[0])} names ${word}`);
};

test('an empty feedback cell is named', () => {
  assert.deepEqual(edgeCaseGaps(plan()), []);
  onlyGap(withRow('E3', '| the clock is down |', '|  |'), 'E3', 'What it says');
  onlyGap(withRow('E3', '| the status line |', '| \t |'), 'E3', 'Where it shows');
  onlyGap(withRow('E3', '| restart it |', '|   |'), 'E3', 'What they can do next');
});

test('evidence and slice are required', () => {
  onlyGap(withRow('E1', /test \|$/, 'read |'), 'E1', 'Evidence', 'read');
  onlyGap(withRow('E1', /test \|$/, ' |'), 'E1', 'Evidence');
  onlyGap(withRow('E3', '| S2 |', '|  |'), 'E3', 'Slice');
  onlyGap(withRow('E3', '| S2 |', '| S9 |'), 'E3', 'S9');
  onlyGap(withRow('E3', '| E3 |', '| E2 |'), 'E2', 'twice');

  const fenced = plan().replace(HEAD, `\`\`\`\n${HEAD}`).replace(`${ROWS.E3}\n`, `${ROWS.E3}\n\`\`\`\n`);
  assert.deepEqual(edgeCaseIds(fenced), [], 'a fenced table is read as none');
  assert.deepEqual(edgeCaseGaps(fenced).filter((gap) => /spec [12] /.test(gap)).length, 2, 'its rows cover nothing');
  onlyGap(fenced.replace(/^None found:.*\n/m, ''), '2.1 Edge cases');
  onlyGap(plan({ table: false, none: '' }), '2.1 Edge cases');
});

test('None found covers a quiet line', () => {
  assert.deepEqual(edgeCaseGaps(PLAN), [], "this run's own plan has no gap");
  onlyGap(plan({ none: 'None found: 1; categories tried: empty.' }), 'spec 3');
  assert.deepEqual(edgeCaseGaps(plan({ rows: [ROWS.E1], none: 'None found: 2-3; categories tried: empty.' })), [], 'a range counts');
});

test('a bullet-list §2 is held to its rows like a numbered one', () => {
  const bullets = plan().replace(/^\| # \| Behaviour.*\n\|.*\n((?:\| \d \|.*\n)+)/m, (_, rows) => rows.replace(/^\| \d \| (.*?) \|.*$/gm, '- $1'));
  assert.deepEqual(edgeCaseGaps(bullets), [], 'the bullets are spec 1-3 by place');
  onlyGap(bullets.replace(/^None found: 3/m, 'None found: 1'), 'spec 3');
  assert.deepEqual(edgeCaseGaps(plan().replace('### 2.1', '- a note\n\n### 2.1')), [], 'a bullet beside a numbered table is no spec line of its own');
  onlyGap(bullets.replace(/^None found: 3/m, 'None found: 1').replace('### 2.1', '| Term | Meaning |\n| --- | --- |\n| lane | a queue |\n\n### 2.1'), 'spec 3');
});

test('a Spec cell range covers every line in it', () => {
  assert.deepEqual(edgeCaseGaps(plan({ rows: [ROWS.E1.replace('| 1 |', '| 1-3 |')], none: '' })), []);
});

test('ids are clean E<n> only', () => {
  assert.deepEqual(edgeCaseIds(plan({ rows: [ROWS.E1.replace('| E1 |', '| **E1** |'), ROWS.E2.replace('| E2 |', '| X |')] })), ['E1']);
});

test('rows are read in order with their cells', () => {
  assert.deepEqual(edgeCaseIds(plan()), ['E1', 'E2', 'E3']);
  assert.deepEqual(edgeCaseIds(plan({ table: false })), []);
  const markdown = plan();
  const e2 = edgeCaseRows(markdown)[1];
  assert.deepEqual(e2, {
    id: 'E2',
    spec: ['1', '2'],
    category: 'repeated',
    where: 'the log',
    says: '`already paused`',
    next: 'carry on',
    slices: ['S1', 'S2'],
    evidence: 'look',
    line: markdown.split('\n').indexOf(ROWS.E2) + 1,
  });
  assert.equal(CATEGORIES.length, 8);
});
