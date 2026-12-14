/**
 * S1 of walkthrough-surface (spec 6): one module reads a gate2's evidence. `gate2EvidenceGaps` is the short-path
 * check moved behind its new name; a ticket without a short plan has no gaps.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gate2EvidenceGaps } from '../gate2-evidence.mjs';

test('a short-path gate2 missing its Gate line is a gap', () => {
  const ticket = { plan: { sliceCount: 2 } };
  const body = 'Verdict: S1 clean\nVerdict: S2 clean\nSecurity: not triggered';
  assert.deepEqual(gate2EvidenceGaps(ticket, { body }), ["a short-path gate2 carries a Gate: line, the slice gate's pass and fail counts"]);
});

test('a ticket with no plan has no gaps', () => {
  assert.deepEqual(gate2EvidenceGaps({}, { body: 'anything' }), []);
});

// cloudflare-security-audit S4 (spec 9, A8): every gate2 says what the per-ticket security review found.
const SECURITY_GAP = 'a gate2 carries a Security: line, the feature\'s security verdict or `not triggered`';

test('a short-path gate2 without a Security line is refused', () => {
  const ticket = { plan: { sliceCount: 1, surface: false } };
  assert.deepEqual(gate2EvidenceGaps(ticket, { body: 'Verdict: S1 clean\nGate: 12 pass, 0 fail' }), [SECURITY_GAP]);
});

test('a full-path gate2 without a Security line is refused', () => {
  const ticket = { plan: { sliceCount: 6, surface: true } };
  assert.deepEqual(gate2EvidenceGaps(ticket, { body: 'QA walked it.', walkthrough: 'itm_0123abcd' }), [SECURITY_GAP]);
});

test('a gate2 with Security: not triggered passes', () => {
  const short = { plan: { sliceCount: 1, surface: false } };
  const full = { plan: { sliceCount: 6, surface: true } };
  assert.deepEqual(gate2EvidenceGaps(short, { body: 'Verdict: S1 clean\nGate: 12 pass, 0 fail\nSecurity: not triggered' }), []);
  assert.deepEqual(gate2EvidenceGaps(full, { body: 'QA walked it.\nSecurity: not triggered', walkthrough: 'itm_0123abcd' }), []);
});

test('a gate2 with an empty Security line is refused', () => {
  const ticket = { plan: { sliceCount: 1, surface: false } };
  assert.deepEqual(gate2EvidenceGaps(ticket, { body: 'Verdict: S1 clean\nGate: 12 pass, 0 fail\nSecurity:' }), [SECURITY_GAP]);
});
