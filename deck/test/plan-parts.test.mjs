/**
 * S1 of build-in-layers (spec 5, 9, 10; E1-E3, E5, E6): a new Gate 1 states its size, the signed plan keeps it, and
 * the closing report names the plan's parts for what they are.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { closingReportOf } from '../closing-report.mjs';
import { sizeGate1Gaps } from '../gate2-evidence.mjs';
import { KIND_GATE1, SIGN_OFF } from '../items.mjs';
import { addReply, listItems, postItem, resolveItem } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';

const REPO = 'D:/work/alpha';
const TICKET = { id: 'itm_0000000000a1', repo: REPO };
const FORM = /`Expected size: 640 changed lines in 1 layer`/;

const gaps = (body, sliceCount = 1) => sizeGate1Gaps(TICKET, { body, sliceCount });

test('a new Gate 1 states its size', () => {
  for (const line of ['', 'Expected size: 0 changed lines in 1 layer', 'Expected size: small', 'Expected size: 300 changed lines in 0 layers']) {
    const owed = gaps(`The design.\n${line}`);
    assert.equal(owed.length, 1, line);
    assert.match(owed[0], FORM);
  }
  const uneven = gaps('Expected size: 300 changed lines in 2 layers and 1 slice', 2);
  assert.equal(uneven.length, 1);
  assert.match(uneven[0], /2 layers, 1 slice\b.*\b2\b/, 'both counts are named');
  assert.deepEqual(gaps('Expected size: 300 changed lines in 2 layers and 1 slice', 3), []);
  assert.deepEqual(sizeGate1Gaps(undefined, { body: 'The design.', sliceCount: 1 }), [], 'nothing without a ticket');
});

test('a Gate 1 without its size is refused, and a signed one keeps it on the plan', (t) => {
  tempDeck(t);
  const plan = { artefact: 'docs/design/x/architecture.md', sha: '0305827', locked: 1, slices: '| S1 |', sliceCount: 3, branch: 'feat/x', surface: false };
  const fields = withTicket(plan, REPO, 'red');
  const post = (body) => postItem({ kind: KIND_GATE1, title: 'Gate 1', body, repo: REPO, ...fields });
  assert.throws(() => post('The design.\nBase: pilot'), FORM);
  const gate = post('The design.\nBase: pilot\nExpected size: 1,200 changed lines in 2 layers and 1 slice');
  addReply(gate.id, SIGN_OFF);
  resolveItem(gate.id, 'Signed off.');
  const { plan: signed } = listItems().find((item) => item.id === fields.ticket);
  assert.deepEqual([signed.size, signed.layers, signed.sliceCount], [1200, 2, 3]);
});

test('fixes added later count as slices', () => {
  const record = { slug: 'x', slices: [{ slice: 'x' }, { slice: 'S1 whole' }, { slice: 'S2 fix' }, { slice: 'S3 fix' }] };
  const lines = (plan) => closingReportOf(record, {}, [], [], undefined, plan).body.split('\n');
  assert.ok(lines({ sliceCount: 1, layers: 1 }).includes('Built in 1 layer, 2 slices:'));
  assert.ok(lines({ sliceCount: 1 }).includes('Slices:'), 'a plan signed before layers');
  assert.ok(lines(undefined).includes('Slices:'), 'no plan');
});
