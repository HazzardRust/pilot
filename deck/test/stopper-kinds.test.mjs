import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ledgerRows } from '../stopper-kinds.mjs';

const T0 = Date.parse('2026-12-01T00:00:00Z');
const MIN = 60_000;
const iso = (offsetMin) => new Date(T0 + offsetMin * MIN).toISOString();
const WINDOW = { from: T0, to: T0 + 600 * MIN };

const row = (sources, id, window = WINDOW) => ledgerRows({ dir: '', items: [], records: [], ...sources }, window).find((r) => r.id === id);

const closedByDeck = (id, ticket, postedMin, resolvedMin) => ({
  id, kind: 'question', ticket, postedAt: iso(postedMin), resolvedAt: iso(resolvedMin), resolvedBy: 'deck', replies: [],
});

test('C2 counts questions closed by the deck, merging overlaps on one ticket', () => {
  const items = [closedByDeck('itm_live', 'tkt_1', 0, 20), closedByDeck('itm_second', 'tkt_1', 0, 20)];
  items.push({ ...closedByDeck('itm_user', 'tkt_1', 0, 20), resolvedBy: 'user' });
  const r = row({ items }, 'C2');
  assert.deepEqual([r.count, r.minutes, r.union], [2, 40, 20]);
});

test('C3 measures from the idle mark to the next reply inside the window', () => {
  const at = T0 + 10 * MIN;
  const ticket = { id: 'tkt_1', idleNoted: at, replies: [{ repliedAt: iso(25) }, { repliedAt: iso(50) }] };
  assert.equal(row({ items: [ticket] }, 'C3').minutes, 15);
  assert.equal(row({ items: [ticket] }, 'C3', { from: T0, to: T0 + 20 * MIN }).minutes, 0);
  const lateOnly = { id: 'tkt_2', crewWaitNoted: iso(10), replies: [{ repliedAt: iso(500) }] };
  const late = row({ items: [lateOnly] }, 'C3', { from: T0, to: T0 + 100 * MIN });
  assert.deepEqual([late.count, late.minutes], [1, 0]);
});

test('C9 counts friction rows naming a trailer and a clear, with no minutes or union', () => {
  const friction = [{ what: 'Trailer lost at the clear' }, { what: 'trailer wording' }, { what: 'clear skipped' }];
  const r = row({ records: [{ record: { updatedAt: iso(30), friction } }] }, 'C9');
  assert.deepEqual([r.count, r.minutes, r.union], [1, 0, null]);
});

test('each kind drops an event one minute before the window start', () => {
  const lost = [{ what: 'trailer lost at clear' }];
  const items = [
    closedByDeck('itm_early', 'tkt_1', -30, -1),
    closedByDeck('itm_inside', 'tkt_2', 0, 1),
    { id: 'tkt_early', idleNoted: T0 - MIN, replies: [{ repliedAt: iso(10) }] },
    { id: 'tkt_inside', idleNoted: T0, replies: [{ repliedAt: iso(10) }] },
  ];
  const records = [{ record: { updatedAt: iso(-1), friction: lost } }, { record: { updatedAt: iso(0), friction: lost } }];
  for (const id of ['C2', 'C3', 'C9']) assert.equal(row({ items, records }, id).count, 1, id);
});
