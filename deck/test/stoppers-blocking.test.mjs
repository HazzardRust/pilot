/**
 * `pilot stoppers --blocking` (stoppers-recount S3, spec 3, 4, L4): answered blocking questions replayed as if posted
 * plain under the deck's own `defaultable`, split into `Blocked` and `decision` by title.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { blockingReplay } from '../stoppers-blocking.mjs';

const MIN = 60_000;
const window = { from: Date.parse('2026-12-01T00:00:00Z'), to: Date.parse('2026-12-02T00:00:00Z') };
const at = (minutes) => new Date(Date.parse('2026-12-01T10:00:00Z') + minutes * MIN).toISOString();

/** A blocking question recommending `Go`, posted at minute 0 and answered by the user with `text` after `waited` minutes. */
const question = (id, waited, text = 'Go', extra = {}) => ({
  id,
  kind: 'question',
  blocking: true,
  title: 'Pick one',
  body: 'b',
  options: ['Go', 'Stop'],
  recommended: 'Go',
  postedAt: at(0),
  resolvedAt: at(waited),
  resolution: text,
  replies: [{ from: 'user', text, repliedAt: at(waited) }],
  ...extra,
});

const zero = { posted: 0, answered: 0, waited: 0, dueUnflagged: 0, matchRec: 0, savedMin: 0 };

test('a long wait answered with the default is a saving', () => {
  const { Blocked, decision } = blockingReplay([question('itm_a', 30)], window);
  assert.deepEqual(decision, { posted: 1, answered: 1, waited: 30, dueUnflagged: 1, matchRec: 1, savedMin: 10 });
  assert.deepEqual(Blocked, zero);
});

test('short waits and other answers are not', () => {
  const short = blockingReplay([question('itm_s', 19)], window).decision;
  assert.deepEqual([short.answered, short.dueUnflagged, short.matchRec, short.savedMin], [1, 0, 0, 0]);
  const other = blockingReplay([question('itm_o', 30, 'Stop')], window).decision;
  assert.deepEqual([other.answered, other.dueUnflagged, other.matchRec, other.savedMin], [1, 1, 0, 0]);
});

test('Blocked: and decision split by title, window on postedAt', () => {
  const blocked = question('itm_b', 30, 'Go', { title: 'Blocked: npm ci refused' });
  const early = question('itm_e', 30, 'Go', { postedAt: '2026-11-30T23:50:00Z' });
  const late = question('itm_l', 30, 'Go', { postedAt: '2026-12-01T23:50:00Z', resolvedAt: '2026-12-02T00:20:00Z' });
  late.replies[0].repliedAt = '2026-12-02T00:20:00Z';
  const plain = question('itm_p', 30, 'Go', { blocking: false });
  const atFrom = question('itm_f', 30, 'Go', { postedAt: '2026-12-01T00:00:00Z', replies: [] });
  const { Blocked, decision } = blockingReplay([blocked, early, late, plain, atFrom], window);
  assert.deepEqual(Blocked, { posted: 1, answered: 1, waited: 30, dueUnflagged: 1, matchRec: 1, savedMin: 10 });
  assert.deepEqual([decision.posted, decision.answered, decision.waited], [2, 0, 0]);
});

test('the replay follows the deck\'s rule', () => {
  const merge = blockingReplay([question('itm_m', 30, 'Go', { title: 'Merging tickets' })], window).decision;
  assert.deepEqual([merge.answered, merge.dueUnflagged, merge.matchRec], [1, 0, 0]);
});
