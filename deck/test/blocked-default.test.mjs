/**
 * blocking-bar S1 (spec 3, 4, 5, 8; L3, L4, L6, A4): a ticketed `Blocked:` step the user has not answered in
 * `DEFAULT_MS` closes Skip it on its own, and no other blocking item is ever defaulted or loses its yield to it.
 * Every test takes its own store or none; the clock is passed, never waited on; nothing touches 4321.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SKIP_IT } from '../blocked-shape.mjs';
import { KIND_QUESTION, KIND_TICKET, KIND_WALKTHROUGH, messagesOf } from '../items.mjs';
import { yieldsDue } from '../lanes.mjs';
import { listItems } from '../store.mjs';
import { defaultsDue, takeDefault } from '../store-defaults.mjs';
import { postStored, tempDeck } from '../testUtils.mjs';

const REPO = path.join('D:', 'work', 'pilot');
const MINUTE = 60_000;
const POSTED = '2026-12-04T10:00:00.000Z';
const AT = (minutes) => Date.parse(POSTED) + minutes * MINUTE;

/** A blocked step in `hooks/lib/blocked.js`'s own shape (`itemFor`), on a ticket. */
const blockedStep = (extra = {}) => ({
  id: 'itm_step',
  kind: KIND_QUESTION,
  title: 'Blocked: npm publish',
  body: 'Auto mode denied a command; it is not retried and not routed around.\n\nCommand: npm publish',
  options: ['I ran it', 'Skip it'],
  recommended: SKIP_IT,
  repo: REPO,
  ticket: 'itm_held',
  blocking: true,
  postedAt: POSTED,
  replies: [],
  ...extra,
});

test('a blocked step closes Skip it at 20 min', (t) => {
  // The hook is CommonJS and exports no item builder, so its recommended literal is read off its source.
  const hook = fs.readFileSync(fileURLToPath(new URL('../../hooks/lib/blocked.js', import.meta.url)), 'utf8');
  assert.ok(hook.includes(`const SKIP = '${SKIP_IT}';`) && hook.includes('recommended: SKIP,'), 'the hook recommends SKIP_IT');
  assert.deepEqual(defaultsDue([blockedStep()], AT(19)), [], '19 minutes is not due');
  assert.deepEqual(defaultsDue([blockedStep()], AT(20)), [{ id: 'itm_step', dueAt: AT(20) }]);

  tempDeck(t);
  const { id, ...fields } = blockedStep({ postedAt: new Date(Date.now() - 21 * MINUTE).toISOString() });
  const step = postStored(fields);
  const closed = takeDefault(step.id);
  assert.equal(closed.resolution, 'Assumed: Skip it (no answer 20 min)');
  const line = messagesOf(listItems().find((item) => item.id === step.id)).at(-1);
  assert.deepEqual([line.from, line.text, line.default], ['deck', 'Skip it', true], 'the deck replies, tagged default');
});

test('the rest never default', () => {
  const blockingAsk = { kind: KIND_QUESTION, repo: REPO, ticket: 'itm_held', blocking: true, postedAt: POSTED, replies: [] };
  const rest = [
    { ...blockingAsk, id: 'itm_conflict', title: 'Merge conflict in D:/work/pilot', options: ['Done', 'Leave it unlanded'], recommended: 'Done' },
    { ...blockingAsk, id: 'itm_barred', title: 'Which schema?', body: 'A or B\n\nBar: schema — the column is shared', options: ['A', 'B'], recommended: 'A' },
    { ...blockingAsk, id: 'itm_proposal', blocking: undefined, title: 'Tickets', proposal: true, options: ['Yes'], recommended: 'Yes' },
    { ...blockingAsk, id: 'itm_merging', blocking: undefined, title: 'Merging tickets', options: ['Merge'], recommended: 'Merge' },
    { ...blockedStep(), id: 'itm_walk', kind: KIND_WALKTHROUGH },
  ];
  assert.deepEqual(defaultsDue(rest, AT(25)), []);
});

test('a blocked step never yields', () => {
  const ticket = { id: 'itm_held', kind: KIND_TICKET, repo: REPO, state: 'yellow', replies: [] };
  assert.deepEqual(yieldsDue([ticket, blockedStep()], REPO, ticket.id, AT(25)), [], 'the default answers it instead');

  const asked = blockedStep({ id: 'itm_ask', title: 'Which?', options: ['A', 'B'], recommended: 'A' });
  assert.deepEqual(yieldsDue([ticket, asked], REPO, ticket.id, AT(25)), [{ ticket: ticket.id, question: 'itm_ask', at: AT(20) }]);
});
