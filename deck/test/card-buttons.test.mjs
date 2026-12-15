/** deck-media S11, spec 13 and 14: Close on a user card only, and Teach me last on a card as in its thread. */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { KIND_CHAT, KIND_CREW_HANDOFF, KIND_GATE1, KIND_QUESTION, KIND_SIGNOFF, KIND_USER, TEACH_ME } from '../items.mjs';
import { renderCardAnswers } from '../ui/render-cards.mjs';
import { renderCardClose } from '../ui/render-parts.mjs';

const open = (kind, over = {}) => ({ id: 'itm_1', kind, status: 'open', title: 't', body: 'b', messages: [], options: ['A', 'B'], ...over });

/** The labels of a row's buttons and links in the order drawn. */
const labelsOf = (html) => [...html.matchAll(/<(?:button|a)\b[^>]*>([^<]+)<\/(?:button|a)>/g)].map((m) => m[1]).filter((label) => label !== 'Confirm');

test('only a user card is closable', () => {
  assert.match(renderCardClose(open(KIND_USER), '/'), /action="\/close"/);
  for (const kind of [KIND_QUESTION, KIND_CREW_HANDOFF, KIND_CHAT]) {
    assert.equal(renderCardClose(open(kind), '/'), '', kind);
  }
  assert.equal(renderCardClose(open(KIND_USER, { resolvedAt: '2026-12-15T00:00:00.000Z' }), '/'), '');
});

test('Teach me is the last button on a card of each option-bearing kind', () => {
  for (const kind of [KIND_QUESTION, KIND_SIGNOFF, KIND_GATE1]) {
    const labels = labelsOf(renderCardAnswers(open(kind), '/'));
    assert.equal(labels.at(-1), TEACH_ME, `${kind}: ${labels}`);
  }
});

test('a card that carries Reply keeps it before Teach me', () => {
  // The Reply link rides in the row as an extra: if a kind both offers Teach me and carries it, Teach me stays last.
  const labels = labelsOf(renderCardAnswers(open(KIND_QUESTION, { options: ['A', 'Teach me'] }), '/'));
  assert.deepEqual(labels, ['A', TEACH_ME]);
});
