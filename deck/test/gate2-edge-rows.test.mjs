/**
 * S3 of edge-cases-in-plans (spec 5, L8; E7, E8, E10): QA's gate2 comment carries a line per edge case of the plan.
 * The plan is this feature's own architecture.md, cut to its first three rows, so the table is the architect's shape.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { qaRowGaps } from '../gate2-evidence.mjs';

const ARTEFACT = 'docs/design/edge-cases-in-plans/architecture.md';
const real = readFileSync(new URL(`../../${ARTEFACT}`, import.meta.url), 'utf8');
/** The real plan with only E1 to E3 left in its table. */
const threeRows = real.split(/\r?\n/).filter((line) => !/^\| E(?:[4-9]|\d\d+) \|/.test(line)).join('\n');
/** The plan with its §2.1 table taken out, as one signed before this change. */
const tableless = real.split(/\r?\n/).filter((line) => !/^\| (?:E\d+|#|---) \|/.test(line)).join('\n');

const ticket = { id: 'itm_t', repo: 'C:/repo', plan: { artefact: ARTEFACT, sha: 'abc1234' } };
const qa = (comment) => ({ kind: 'gate2', author: 'qa', comment });

/** A readPlan that hands back `text` and counts its calls. */
function reader(text) {
  const calls = [];
  const read = (...args) => {
    calls.push(args);
    return text;
  };
  return Object.assign(read, { calls });
}

test('a missing row is refused', () => {
  const read = reader(threeRows);
  const gaps = qaRowGaps(ticket, qa('| E1 | ran it | passed |\nE3: ran it, passed'), read);
  assert.deepEqual(gaps, ["the comment has no line for E2 of the plan's edge cases; run it and add its line"]);
  assert.deepEqual(read.calls, [['C:/repo', 'abc1234', ARTEFACT]]);
});

test('every row passes', () => {
  assert.deepEqual(qaRowGaps(ticket, qa('| E1 | ran | ok |\n| E2 | ran | ok |\n  E3 ran, ok'), reader(threeRows)), []);
});

test('an E1 line does not stand for E10', () => {
  const ten = real.split(/\r?\n/).filter((line) => !/^\| E(?:[2-9]|1[1-9]|[2-9]\d) \|/.test(line)).join('\n');
  const gaps = qaRowGaps(ticket, qa('| E1 | ran | ok |\nE10x'), reader(ten));
  assert.deepEqual(gaps, ["the comment has no line for E10 of the plan's edge cases; run it and add its line"]);
});

test('an old plan is not checked', () => {
  assert.deepEqual(qaRowGaps(ticket, qa('no rows here'), reader(tableless)), []);
  assert.deepEqual(qaRowGaps(ticket, qa('no rows here'), reader(null)), []);
});

test('a plan that cannot be read is not checked', () => {
  const throwing = () => {
    throw new Error('git failed');
  };
  assert.deepEqual(qaRowGaps(ticket, qa('no rows here'), throwing), []);
});

test("only QA's gate2", () => {
  const read = reader(threeRows);
  assert.deepEqual(qaRowGaps(ticket, { kind: 'gate2', author: 'pilot:pilot' }, read), []);
  assert.deepEqual(qaRowGaps(ticket, { kind: 'gate2', author: 'pilot' }, read), []);
  assert.deepEqual(read.calls, []);
});

test('a ticket with no signed plan is not checked', () => {
  const read = reader(threeRows);
  assert.deepEqual(qaRowGaps({ id: 'itm_t' }, qa(''), read), []);
  assert.deepEqual(qaRowGaps(undefined, qa(''), read), []);
  assert.deepEqual(read.calls, []);
});
