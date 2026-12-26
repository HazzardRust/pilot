/**
 * The problem analyst's two routes (self-right S7, spec 4, 8; A4). A confirmed cause inside the bar starts a self-right
 * and one past it is a case, so both analysts' files state the bar, and this reads their numbers against `BAR`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BAR } from '../self-right-bar.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const PROBLEM = 'agents/pilot-problem-analyst.md';
const OPPORTUNITY = 'agents/pilot-opportunity-analyst.md';

/** Every statement of the bar in `rel`, from its first words to its last, on one line. */
const barsIn = (rel) => read(rel).replace(/\s+/g, ' ').match(/a confirmed cause whose fix is [^.]*? no protected path/g) ?? [];

test('the two files state one bar', () => {
  const stated = [PROBLEM, OPPORTUNITY].map(barsIn);
  assert.deepEqual(stated.map((bars) => bars.length), [1, 1], 'each file states the bar once');
  const [[problem], [opportunity]] = stated;
  assert.equal(problem, opportunity);
  assert.deepEqual(problem.match(/\d+/g).map(Number), [BAR.lines, BAR.files, BAR.testLines]);
});
