/**
 * picture-first S8 (spec 9; L10, E16, E17): the grammar of a plan's `### 2.2 Functions`, and of the `Functions:` line
 * that gives a slice its share.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { functionGaps, functionIds, functionRows } from '../functions.mjs';

const HEAD = ['| # | Screen | Function | Seen | Built by |', '| --- | --- | --- | --- | --- |'];
const plan = (...section) => [
  '# t', '', '## 2. Spec', '', '1. A line.', '', '### 2.1 Edge cases', '', 'None found: 1; categories tried: empty.', '',
  '### 2.2 Functions', '', ...section, '', '## 8. Slices', '', '| Slice | Title |', '| --- | --- |', '| S1 | one |', '| [S2](slices/S2.md) | two |', '',
].join('\n');
const table = (...rows) => plan(...HEAD, ...rows);
const GOOD = '| F1 | home | open a card: its thread shows | screen | S1 |';
/** The first row's line in `table`. */
const ROW = 15;

/** Each gap as `<line> <message>`, matched one to one. */
function gapsAre(markdown, ...patterns) {
  const found = functionGaps(markdown).map(({ line, message }) => `${line} ${message}`);
  assert.equal(found.length, patterns.length, found.join('\n'));
  patterns.forEach((pattern, i) => assert.match(found[i], pattern));
}

test('a function with no slice and no reason is refused', () => {
  assert.deepEqual(functionGaps(table(GOOD, '| F2 | home | pin | screen, code `ui/pin.js` | [S2](slices/S2.md) |', '| F3 | home | sort | code `ui/a.js` | **left out:** nobody sorts |')), []);
  gapsAre(table(GOOD, '| F2 | home | pin | screen | |'), /^16 F2: "Built by" is empty/);
  for (const built of ['left out', 'left out:', 'later', 'S1, S2']) gapsAre(table(`| F2 | home | pin | screen | ${built} |`), /^15 F2: "Built by" is "/);
  gapsAre(table('| F2 | home | pin | screen | S9 |'), /^15 F2: S9 is not a slice in §8/);
  gapsAre(table(GOOD, GOOD), /^16 F1 is given twice/);
  gapsAre(table('| | home | pin | screen | S1 |'), /^15 the function row at line 15 has no F<n> id/);
  gapsAre(table('| F2 | | | | S1 |'), /F2: "Screen" is empty/, /F2: "Function" is empty/, /F2: "Seen" is empty/);
  gapsAre(table('| F2 | home: top | pin | yes | S1 |'), /"Screen" holds a colon/, /"Seen" is "yes"; name screen, code <path>/);
});

test('a function outside the one table is refused, never skipped', () => {
  gapsAre(table(GOOD, '', '| F2 | home | pin | screen | |'), /^17 the function row at line 17 is outside the first table/);
  gapsAre(table(GOOD, '', 'The thread:', '', ...HEAD, '| F2 | thread | reply | screen | S1 |'), /^21 .*outside the first table/);
  gapsAre(table(GOOD, '', '### Thread', '', ...HEAD, '| F2 | thread | reply | screen | |'), /^21 .*outside the first table/);
  gapsAre(table(GOOD, 'F2 | home | pin | screen | |', '| F3 | home | sort | screen | |'), /^16 .*outside the first table/, /^17 .*outside the first table/);
});

test('a plan with no screen says so in one line', () => {
  assert.deepEqual(functionGaps(plan('No screen: only a rule changes.')), []);
  gapsAre(plan('No screen:'), /^13 "No screen:" owes a reason/);
  gapsAre(plan(), /^11 ### 2.2 Functions lists no function/);
  gapsAre(table(), /^11 .*lists no function/);
  gapsAre(plan('```', ...HEAD, GOOD, 'No screen: fenced', '```'), /^11 .*a fenced table is not read/);
  gapsAre(plan('No screen: none', '', ...HEAD, GOOD), /^13 a function table and a "No screen:" line/);
  gapsAre(plan().replace('### 2.2 Functions', ''), /^1 no ### 2.2 Functions section in §2/);
  gapsAre('', /^1 no ### 2.2 Functions section/);
});

test('the rows say who builds each function, or why nobody does', () => {
  assert.deepEqual(functionRows(table(GOOD, '| **F2** | home | pin | screen | left out: nobody pins |')), [
    { id: 'F1', screen: 'home', function: 'open a card: its thread shows', seen: 'screen', slice: 'S1', leftOut: '', line: ROW },
    { id: 'F2', screen: 'home', function: 'pin', seen: 'screen', slice: '', leftOut: 'nobody pins', line: ROW + 1 },
  ]);
  assert.deepEqual(functionRows(plan('No screen: a rule.')), []);
  assert.deepEqual(functionRows('# an older plan'), []);
});

test('a slice carries its share', () => {
  assert.deepEqual(functionIds('Functions: F1, F3-F5'), ['F1', 'F3', 'F4', 'F5']);
  assert.deepEqual(functionIds('# S1 t\r\n\r\nSee F9.\r\nFunctions: F2\r\n'), ['F2'], 'the whole file, its line alone read');
  assert.deepEqual(functionIds('Functions: none, F2 is left out'), []);
  assert.deepEqual(functionIds('# S1 F9\n'), []);
});
