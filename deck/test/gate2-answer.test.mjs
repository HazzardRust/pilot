/**
 * S2 of plain-words (spec 1, 2, 3; L2-L4, A3, A7): a gate2 on a planned ticket opens with its plain answer, the five
 * labelled parts in order, with no jargon token in it and the checks below. The two fixtures were captured from the
 * deck store on 2026-12-14: itm_be8263281036's gate2 body, and QA's 11:52 reply on it, each unedited.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { KIND_GATE1, KIND_GATE2, KIND_TICKET, SIGN_OFF } from '../items.mjs';
import { DeckRefusal, addReply, listItems, postItem, resolveItem } from '../store.mjs';
import { ANSWER_PARTS, gate2AnswerGaps } from '../gate2-answer.mjs';
import { gate2EvidenceGaps } from '../gate2-evidence.mjs';
import { shapedTicketBody, takeLive, tempDeck } from '../testUtils.mjs';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const OLD_BODY = fixture('gate2-old-body.md');
const EXEMPLAR = fixture('gate2-plain-answer.md');
const SHAPE_GAP = 'a gate2 opens with its plain answer: Straight answer:, Better:, Worse or costlier:, How sure:, My read:';
const TABLE = ['| spec | result | evidence |', '|---|---|---|', '| 1 | pass | deck/test/gate2-answer.test.mjs 4/4 at 0305827 |'].join('\n');
const REPO = path.resolve('D:/work/answer');

/** A plain answer, each part one line; `better` replaces the Better: line's text. */
const answer = (better = 'the refusal names what is missing.') => [
  'Straight answer: an improvement.',
  `Better: ${better}`,
  'Worse or costlier: one more check on each post.',
  'How sure: fairly. 4 of 4 checks pass.',
  'My read: sign off.',
].join('\n');

test('the five parts are the labels, in order', () => {
  assert.deepEqual([...ANSWER_PARTS], ['Straight answer:', 'Better:', 'Worse or costlier:', 'How sure:', 'My read:']);
  assert.ok(Object.isFrozen(ANSWER_PARTS));
});

test('the old body is refused, naming the five labels', () => {
  assert.deepEqual(gate2AnswerGaps(OLD_BODY), [SHAPE_GAP]);
});

test('the parts out of order, or a table or Security: line before My read:, are refused', () => {
  const swapped = answer().replace('Better:', 'TMP:').replace('Worse or costlier:', 'Better:').replace('TMP:', 'Worse or costlier:');
  assert.deepEqual(gate2AnswerGaps(swapped), [SHAPE_GAP], 'Worse before Better');
  assert.deepEqual(gate2AnswerGaps(answer().replace('My read:', `${TABLE}\nMy read:`)), [SHAPE_GAP], 'a table before My read:');
  assert.deepEqual(gate2AnswerGaps(answer().replace('My read:', 'Security: approve\nMy read:')), [SHAPE_GAP], 'Security: before My read:');
  assert.deepEqual(gate2AnswerGaps(answer().replace('How sure:', '- How sure:')), [SHAPE_GAP], 'a label inside a bullet is not at line start');
  assert.deepEqual(gate2AnswerGaps(''), [SHAPE_GAP]);
});

test('the exemplar with the checks below has no gap, and posts unedited on a planned ticket', (t) => {
  const body = `${EXEMPLAR}\n\n${TABLE}\n\nSecurity: approve`;
  assert.deepEqual(gate2AnswerGaps(body), []);
  tempDeck(t);
  const ticket = takeLive(postItem({ kind: KIND_TICKET, title: 'Plain', body: shapedTicketBody('plain'), repo: REPO }).id);
  const gate = postItem({
    kind: KIND_GATE1, title: 'Gate 1', body: 'The artefact.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices', repo: REPO, artefact: 'docs/design/x/architecture.md',
    sha: '31efcb0', locked: 1, slices: '| S1 |', sliceCount: 3, branch: 'feat/x', ticket: ticket.id, surface: false,
  });
  addReply(gate.id, SIGN_OFF);
  resolveItem(gate.id, 'Signed off.');
  const planned = listItems().find((item) => item.id === ticket.id);
  assert.equal(typeof planned.plan?.surface, 'boolean', 'the plan guard holds');
  assert.throws(
    () => postItem({ kind: KIND_GATE2, title: 'Gate 2', body: OLD_BODY, repo: REPO, pr: '#250', sha: '0305827', ticket: ticket.id }),
    (error) => error instanceof DeckRefusal && error.message.startsWith(SHAPE_GAP),
    'the old body is refused at post',
  );
  assert.equal(postItem({ kind: KIND_GATE2, title: 'Gate 2', body, repo: REPO, pr: '#250', sha: '0305827', ticket: ticket.id }).body, body);
});

test('a jargon token in the answer is refused, quoting it; the same in the checks below is not', () => {
  assert.deepEqual(gate2AnswerGaps(answer('deck/store.mjs refuses it.')), ["a gate2's plain answer holds a path: deck/store.mjs; say it in plain words"]);
  assert.deepEqual(gate2AnswerGaps(`${answer()}\n\n| spec | result | evidence |\n|---|---|---|\n| 1 | pass | deck/store.mjs |`), []);
  assert.deepEqual(gate2AnswerGaps(`${answer()}\n\nSecurity: approve\nFixed in deck/store.mjs at 0305827.`), [], 'below the Security: line');
  assert.deepEqual(gate2AnswerGaps(`${answer()}\n\n## Checks\nFixed in deck/store.mjs.`), [], 'below a ## heading');
  assert.deepEqual(gate2AnswerGaps(`Seen at itm_0a1b2c3d4e5f.\n${answer()}`), [], 'text before Straight answer: is not the answer');
});

test('Verdict: and Gate: lines end the answer, with no heading between', () => {
  assert.deepEqual(gate2AnswerGaps(`${answer()}\nVerdict: S1 clean\nGate: 6511 pass, 0 fail\nSecurity: approve`), []);
  assert.deepEqual(gate2AnswerGaps(`${answer()}\nGate: 6511 pass at 0305827\nVerdict: S1 clean`), []);
});

test('many jargon tokens name the first five and count the rest', () => {
  const gaps = gate2AnswerGaps(answer(Array.from({ length: 8 }, (_, i) => `x/f${i}.mjs`).join(' ')));
  assert.equal(gaps.length, 6);
  assert.equal(gaps[0], "a gate2's plain answer holds a path: x/f0.mjs; say it in plain words");
  assert.equal(gaps[5], 'and 3 more jargon tokens in the plain answer');
});

test('a long answer is one refusal, never scanned, answered fast', () => {
  const long = answer(`${'a/'.repeat(50_000)}${'0123456789abcdef'.repeat(6_250)}`);
  const started = performance.now();
  const gaps = gate2AnswerGaps(long);
  assert.ok(performance.now() - started < 1000, `answered in ${performance.now() - started} ms`);
  assert.equal(gaps.length, 1);
  assert.match(gaps[0], /^a gate2's plain answer is too long: \d+ chars, at most 3000$/);
});

test('the checks stay checked: an answer-first body with no table is still refused for the table', () => {
  const full = { plan: { sliceCount: 3, surface: false } };
  const tableGap = 'a gate2 with no walkthrough carries the checks table: | spec line | result | evidence |';
  assert.deepEqual(gate2EvidenceGaps(full, { body: `${answer()}\n\nSecurity: approve` }), [tableGap]);
  assert.deepEqual(gate2EvidenceGaps(full, { body: `QA passed.\n${TABLE}\nSecurity: approve` }), [SHAPE_GAP], 'the answer gap comes first');
  assert.deepEqual(gate2EvidenceGaps(full, { body: 'QA passed.\nSecurity: approve' }), [SHAPE_GAP, tableGap], 'every gap at once');
  assert.deepEqual(gate2EvidenceGaps({ plan: { sliceCount: 3 } }, { body: OLD_BODY }), [], 'no answer check without the plan guard');
  assert.deepEqual(gate2EvidenceGaps({}, { body: OLD_BODY }), [], 'nor on a ticket with no plan');
});
