/**
 * handoff-rate S1: pilot hand-offs per day (spec 1, 5, 6). `rateOf` is the pure count; `handoffRate` reads the
 * trace files of a scratch store directory, written by the real writer `step()` where the rows' shape matters.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { step } from '../../hooks/lib/wrapper-log.js';
import { handoffRate, rateOf } from '../handoff-rate.mjs';
import { REGIONS } from '../view/index.mjs';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** One trace row in the shape the live trace holds for a pilot hand-off step. */
const row = (item, stepName, at) => ({ at, step: stepName, kind: 'handoff', item });
const utcDay = (iso) => iso.slice(0, 10);

test('day rows count each pilot hand-off once, in one outcome', () => {
  const a = '2026-12-05T10:00:00.000Z';
  const b = '2026-12-04T10:00:00.000Z';
  const rows = [
    row('itm_failed', 'posted', a), row('itm_failed', 'handed', a), row('itm_failed', 'failed', a),
    row('itm_letgo', 'posted', a), row('itm_letgo', 'letgo', a), row('itm_letgo', 'woken', a), row('itm_letgo', 'resolved', a),
    row('itm_done', 'posted', a), row('itm_done', 'handed', a), row('itm_done', 'resolved', a),
    row('itm_open', 'posted', a), row('itm_open', 'handed', a),
    row('itm_b1', 'posted', b), row('itm_b1', 'resolved', '2026-12-05T10:00:00.000Z'),
    row('itm_b2', 'posted', b),
    // Not pilot hand-offs: a crew step, a row with no item, a deck start.
    { at: a, step: 'stopped', kind: 'crew-handoff', ticket: 'itm_t', agent: 'x' },
    { at: a, step: 'deck started', version: '1' },
    null,
  ];
  const rate = rateOf(rows, { dayOf: utcDay });
  assert.deepEqual(rate.days, [
    { day: '2026-12-05', posted: 4, completed: 1, failed: 1, letgo: 1, open: 1, crew: 0 },
    { day: '2026-12-04', posted: 2, completed: 1, failed: 0, letgo: 0, open: 1, crew: 0 },
  ]);
  for (const d of rate.days) assert.equal(d.completed + d.failed + d.letgo + d.open, d.posted);
  assert.deepEqual(rate.totals, { posted: 6, completed: 2, failed: 1, letgo: 1, open: 2, crew: 0 });
});

test('the newest 14 days are kept, newest first; the totals cover every day', () => {
  const rows = Array.from({ length: 16 }, (_, i) => row(`itm_${i}`, 'posted', `2026-11-${String(i + 1).padStart(2, '0')}T10:00:00.000Z`));
  const rate = rateOf(rows, { dayOf: utcDay });
  assert.equal(rate.days.length, 14);
  assert.equal(rate.days[0].day, '2026-11-16');
  assert.equal(rate.days[13].day, '2026-11-03');
  assert.equal(rate.totals.posted, 16);
});

test('failed outranks let go and resolved', () => {
  const at = '2026-12-05T10:00:00.000Z';
  const rows = [
    row('itm_1', 'posted', at), row('itm_1', 'letgo', at), row('itm_1', 'failed', at),
    row('itm_2', 'posted', at), row('itm_2', 'resolved', at), row('itm_2', 'failed', at),
  ];
  assert.deepEqual(rateOf(rows, { dayOf: utcDay }).totals, { posted: 2, completed: 0, failed: 2, letgo: 0, open: 0, crew: 0 });
});

test('a late-evening row lands on its local day', (t) => {
  // A zone ahead of UTC, so the run is the same on a UTC machine: 23:30 and 00:30 local on 12-05 are
  // 13:30 and 14:30 UTC on 12-05 and 12-04.
  const before = process.env.TZ;
  process.env.TZ = 'Australia/Brisbane';
  t.after(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });
  const late = new Date(2026, 11, 5, 23, 30).toISOString();
  const early = new Date(2026, 11, 5, 0, 30).toISOString();
  assert.equal(early, '2026-12-04T14:30:00.000Z', 'the zone took');
  const rate = rateOf([row('itm_late', 'posted', late), row('itm_early', 'posted', early)]);
  assert.deepEqual(rate.days.map((d) => [d.day, d.posted]), [['2026-12-05', 2]]);
});

test('a row with no readable time is not counted', () => {
  assert.deepEqual(rateOf([row('itm_x', 'posted', 'nope'), row('itm_y', 'posted', 7)]).days, []);
});

function scratchDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-rate-'));
  made.push(dir);
  return dir;
}

/** Rows written by the real writer, `step()`, into `dir` as a scratch deck directory. */
function writeInto(dir, rows) {
  const before = process.env.PILOT_DECK_DIR;
  process.env.PILOT_DECK_DIR = dir;
  try {
    rows.forEach(step);
  } finally {
    if (before === undefined) delete process.env.PILOT_DECK_DIR;
    else process.env.PILOT_DECK_DIR = before;
  }
}

const ALLOWED = new Set(['days', 'totals', 'tickets', 'day', 'ticket', 'crew', 'posted', 'completed', 'failed', 'letgo', 'open',
  'handoffs', 'id', 'kind', 'at', 'when', 'outcome', 'tokens', 'early']);

function everyEntry(value, seen = []) {
  if (Array.isArray(value)) value.forEach((v) => everyEntry(v, seen));
  else if (value !== null && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      seen.push({ key, value: v });
      everyEntry(v, seen);
    }
  }
  return seen;
}

test('nothing but counts and day strings leaves the reader', () => {
  const dir = scratchDir();
  const session = 'sess-6f1d2c9a-secret';
  const root = path.join(dir, 'secret-root');
  writeInto(dir, [
    { step: 'posted', kind: 'handoff', item: 'itm_one', session, root, agent: 'agent-secret' },
    { step: 'resolved', kind: 'handoff', item: 'itm_one', session, root, agent: 'agent-secret' },
  ]);
  fs.copyFileSync(path.join(dir, 'handoff-trace.jsonl'), path.join(dir, 'handoff-trace.jsonl.old'));
  const raw = fs.readFileSync(path.join(dir, 'handoff-trace.jsonl'), 'utf8');
  assert.ok(raw.includes(session) && raw.includes('agent-secret'), 'the writer kept the fields this test guards against');

  const rate = handoffRate(dir);
  assert.equal(rate.totals.posted, 1);
  for (const { key, value } of everyEntry(rate)) {
    assert.ok(ALLOWED.has(key), `key ${key} is outside the allow-list`);
    if (typeof value === 'string') assert.match(value, /^(\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?|\d{2}-\d{2} \d{2}:\d{2}|itm_\w+|pilot|crew|completed|failed|letgo|open)$/);
    else if (typeof value !== 'object') assert.ok(['number', 'boolean'].includes(typeof value));
  }
  const text = JSON.stringify(rate);
  for (const secret of [session, root, 'agent-secret']) assert.ok(!text.includes(secret), `${secret} reached the rate`);
});

test('the reader re-reads only when a file changes', () => {
  const dir = scratchDir();
  writeInto(dir, [{ step: 'posted', kind: 'handoff', item: 'itm_a' }]);
  const first = handoffRate(dir);
  assert.equal(handoffRate(dir), first);
  writeInto(dir, [{ step: 'posted', kind: 'handoff', item: 'itm_b' }]);
  const second = handoffRate(dir);
  assert.notEqual(second, first);
  assert.equal(second.totals.posted, 2);
  assert.equal(handoffRate(dir), second);
});

test('the region reads the trace of the store the view was read from, and none without one', () => {
  const dir = scratchDir();
  writeInto(dir, [{ step: 'posted', kind: 'handoff', item: 'itm_a' }]);
  const reads = { seq: 1, items: [], runs: [], numbers: {}, agents: [], added: [], alerts: {}, lanes: {}, held: [] };
  const query = { screen: 'home' };
  assert.equal(REGIONS.handoffRate({ reads: { ...reads, dir }, query }).totals.posted, 1);
  assert.equal(REGIONS.handoffRate({ reads, query }).totals.posted, 0);
});

test('no trace file is no hand-offs', () => {
  assert.deepEqual(handoffRate(scratchDir()), { days: [], totals: { posted: 0, completed: 0, failed: 0, letgo: 0, open: 0, crew: 0 }, tickets: [], handoffs: [] });
});

/** A crew hand-off's rows: the `posted` row names the item and its ticket; later rows name the item only. */
const crew = (item, ticket, at) => [
  { at, step: 'posted', kind: 'crew-handoff', item, ticket },
  { at, step: 'resolved', kind: 'crew-handoff', item },
];

test('crew hand-offs count per day and per ticket', () => {
  const d1 = '2026-12-05T10:00:00.000Z';
  const d2 = '2026-12-04T10:00:00.000Z';
  const rows = [
    ...crew('itm_c1', 'itm_ta', d1), ...crew('itm_c2', 'itm_ta', d1), ...crew('itm_c3', 'itm_tb', d2),
    // Ticket-only rows belong to no item: not hand-offs.
    ...['stopped', 'spawned', 'granted', 'stopped'].map((s) => ({ at: d1, step: s, kind: 'crew-handoff', ticket: 'itm_tb', agent: 'x' })),
  ];
  const rate = rateOf(rows, { dayOf: utcDay });
  assert.deepEqual(rate.tickets, [{ ticket: 'itm_ta', crew: 2 }, { ticket: 'itm_tb', crew: 1 }]);
  assert.deepEqual(rate.days.map((d) => [d.day, d.crew, d.posted]), [['2026-12-05', 2, 0], ['2026-12-04', 1, 0]]);
});

test('a ticket id that is not an item id is dropped', () => {
  const at = '2026-12-05T10:00:00.000Z';
  const rate = rateOf([...crew('itm_c1', 'x y', at), ...crew('itm_c2', 'itm_ok', at)], { dayOf: utcDay });
  assert.deepEqual(rate.tickets, [{ ticket: 'itm_ok', crew: 1 }]);
});

test('a crew hand-off with no ticket counts in its day, the totals and the list, not in tickets', () => {
  const at = '2026-12-13T07:29:51.653Z';
  const rate = rateOf([{ at, step: 'posted', kind: 'crew-handoff', item: 'itm_bare' }, ...crew('itm_c1', 'itm_ok', at)], { dayOf: utcDay });
  assert.deepEqual(rate.days.map((d) => [d.day, d.crew]), [['2026-12-13', 2]]);
  assert.equal(rate.totals.crew, 2);
  assert.deepEqual(rate.tickets, [{ ticket: 'itm_ok', crew: 1 }]);
  assert.deepEqual(rate.handoffs.map((h) => h.id).sort(), ['itm_bare', 'itm_c1']);
});

const posted = (item, at, tokens, kind = 'handoff', ticket) => ({ at, step: 'posted', kind, item, ticket, tokens });

test('a row shows the token figure its posted line holds', () => {
  const at = '2026-12-05T10:00:00.000Z';
  const rate = rateOf([
    posted('itm_with', at, 231000), { at, step: 'resolved', kind: 'handoff', item: 'itm_with' },
    posted('itm_without', at, undefined),
    posted('itm_odd', at, 'lots'),
    posted('itm_crew', at, 5000, 'crew-handoff', 'itm_t'),
  ], { dayOf: utcDay });
  const byId = Object.fromEntries(rate.handoffs.map((h) => [h.id, h]));
  assert.equal(byId.itm_with.tokens, 231000);
  assert.equal(byId.itm_with.outcome, 'completed');
  assert.equal(byId.itm_with.kind, 'pilot');
  assert.equal(byId.itm_without.tokens, null);
  assert.equal(byId.itm_odd.tokens, null);
  assert.deepEqual(
    [byId.itm_crew.kind, byId.itm_crew.outcome, byId.itm_crew.tokens],
    ['crew', null, 5000],
  );
});

test('a listed row names its local time and no ticket', () => {
  const at = '2026-12-05T10:07:00.000Z';
  const [crewRow] = rateOf([posted('itm_c', at, 5000, 'crew-handoff', 'itm_t')], { dayOf: utcDay }).handoffs;
  const d = new Date(at);
  const pad = (n) => String(n).padStart(2, '0');
  assert.equal(crewRow.when, `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`);
  assert.equal('ticket' in crewRow, false);
});

test('only a figure under the advisory mark is early', () => {
  const at = '2026-12-05T10:00:00.000Z';
  const rate = rateOf([posted('itm_a', at, 100000), posted('itm_b', at, 230000), posted('itm_c', at, undefined)], { dayOf: utcDay });
  const early = Object.fromEntries(rate.handoffs.map((h) => [h.id, h.early]));
  assert.deepEqual(early, { itm_a: true, itm_b: false, itm_c: false });
});

test('only an item id names a listed row, and the first posted line holds the figure', () => {
  const at = '2026-12-05T10:00:00.000Z';
  const rate = rateOf([
    posted('sess-6f1d2c9a-secret', at, 1000),
    posted('itm_twice', at, 1000), posted('itm_twice', at, 999000),
  ], { dayOf: utcDay });
  assert.deepEqual(rate.handoffs.map((h) => [h.id, h.tokens]), [['itm_twice', 1000]]);
  assert.equal(rate.totals.posted, 2, 'the odd id is still counted');
});

test('the list holds the newest 30 hand-offs, newest first', () => {
  const rows = Array.from({ length: 35 }, (_, i) => posted(`itm_${i}`, `2026-11-${String(i % 28 + 1).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00:00.000Z`, 1000));
  const { handoffs } = rateOf(rows, { dayOf: utcDay });
  assert.equal(handoffs.length, 30);
  const times = handoffs.map((h) => Date.parse(h.at));
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
});
