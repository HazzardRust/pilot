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
    { at: a, step: 'posted', kind: 'crew-handoff', item: 'itm_crew', ticket: 't' },
    { at: a, step: 'stopped', kind: 'crew-handoff', ticket: 't', agent: 'x' },
    { at: a, step: 'deck started', version: '1' },
    null,
  ];
  const rate = rateOf(rows, { dayOf: utcDay });
  assert.deepEqual(rate.days, [
    { day: '2026-12-05', posted: 4, completed: 1, failed: 1, letgo: 1, open: 1 },
    { day: '2026-12-04', posted: 2, completed: 1, failed: 0, letgo: 0, open: 1 },
  ]);
  for (const d of rate.days) assert.equal(d.completed + d.failed + d.letgo + d.open, d.posted);
  assert.deepEqual(rate.totals, { posted: 6, completed: 2, failed: 1, letgo: 1, open: 2 });
});

test('the newest 14 days are kept, newest first; the totals cover every day', () => {
  const rows = Array.from({ length: 16 }, (_, i) => row(`itm_${i}`, 'posted', `2026-11-${String(i + 1).padStart(2, '0')}T10:00:00.000Z`));
  const rate = rateOf(rows, { dayOf: utcDay });
  assert.equal(rate.days.length, 14);
  assert.equal(rate.days[0].day, '2026-11-16');
  assert.equal(rate.days[13].day, '2026-11-03');
  assert.equal(rate.totals.posted, 16);
});

test('a late-evening row lands on its local day', () => {
  // Either side of local midnight: in any zone off UTC, one of the two falls on another UTC date.
  const late = new Date(2026, 11, 5, 23, 30).toISOString();
  const early = new Date(2026, 11, 5, 0, 30).toISOString();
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

const ALLOWED = new Set(['days', 'totals', 'day', 'posted', 'completed', 'failed', 'letgo', 'open']);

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
    if (typeof value === 'string') assert.match(value, /^\d{4}-\d{2}-\d{2}$/);
    else if (typeof value !== 'object') assert.equal(typeof value, 'number');
  }
  const text = JSON.stringify(rate);
  for (const secret of [session, root, 'agent-secret', 'itm_one']) assert.ok(!text.includes(secret), `${secret} reached the rate`);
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

test('no trace file is no hand-offs', () => {
  assert.deepEqual(handoffRate(scratchDir()), { days: [], totals: { posted: 0, completed: 0, failed: 0, letgo: 0, open: 0 } });
});
