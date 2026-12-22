/**
 * edge-cases-in-plans S7 (spec 8, 12; A5): a ticket post carries no size, since the architect
 * sizes a ticket at Gate 1 and the deck refuses `sliceCount` on one. Lints only (ADR 0180):
 * the field name and the retired aim stay out of the texts that post tickets.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TICKET_MAKING = 'skills/ticket-making/SKILL.md';
const POSTERS = [
  'agents/pilot-auditor.md',
  'agents/pilot-problem-analyst.md',
  'agents/pilot-opportunity-analyst.md',
  TICKET_MAKING,
];

/** The lines of a file matching `pattern`, as `<file>:<n>: <line>`, so a failure names them. */
const linesMatching = (rel, pattern) =>
  fs
    .readFileSync(path.join(ROOT, rel), 'utf8')
    .split(/\r?\n/)
    .flatMap((line, i) => (pattern.test(line) ? [`${rel}:${i + 1}: ${line}`] : []));

test('no ticket poster names the sliceCount field', () => {
  // lint: forbidden field, which the deck refuses on a ticket
  assert.deepEqual(POSTERS.flatMap((rel) => linesMatching(rel, /sliceCount/)), []);
});

test('ticket-making states no slice aim', () => {
  // lint: forbidden pattern, the retired 20-slice aim the pilot sized towards (issue #274)
  assert.deepEqual(linesMatching(TICKET_MAKING, /aimed at \d+/i), []);
});

test('the proposal table carries no Estimate column', () => {
  // lint: forbidden column
  assert.deepEqual(linesMatching(TICKET_MAKING, /^\|.*\| Estimate \|/), []);
});
