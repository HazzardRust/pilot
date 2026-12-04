/**
 * The log stopper kinds C4-C8 (stoppers-recount S5): each reads a log and its rotation from the store dir, filters
 * on the one event time, and names a missing file or a torn line. Every log here is seeded in a temp dir; the real
 * logs' numbers are QA's, on a temp copy (L6).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main } from '../stoppers.mjs';
import { ledgerRows } from '../stopper-kinds.mjs';
import { readLogs } from '../stopper-logs.mjs';

const MIN = 60_000;
const T0 = Date.parse('2026-12-01T10:00:00Z');
const at = (min) => new Date(T0 + min * MIN).toISOString();
const window = { from: T0, to: T0 + 600 * MIN };
const ARGV = ['--from', at(0), '--to', at(600)];

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stopper-logs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'tests'));
  return dir;
}

const write = (dir, name, lines) => fs.writeFileSync(path.join(dir, name), `${lines.join('\n')}\n`);
const json = (rows) => rows.map((row) => JSON.stringify(row));
const stamped = (min, text = 'deck did not answer') => `${at(min)} wrapper: ${text}`;
const verdict = (min, v, agent = 'pilot:a') => ({ when: at(min), agent, verdict: v });
const sources = (dir, items = []) => ({ items, records: [], logs: readLogs(dir) });
const row = (rows, id) => rows.find((r) => r.id === id);
const sink = () => {
  let text = '';
  return { write: (chunk) => { text += chunk; return true; }, get text() { return text; } };
};
const run = (dir) => {
  const out = sink();
  const err = sink();
  const code = main(ARGV, { dir, out, err });
  return { code, out: out.text, err: err.text };
};

/** A deck.json the command can read, holding `items`, and a month archive holding `archived`. */
function seedStore(dir, items, archived = []) {
  fs.writeFileSync(path.join(dir, 'deck.json'), JSON.stringify({ items, records: [] }));
  fs.writeFileSync(path.join(dir, 'deck.archive-2026-12.json'), JSON.stringify({ items: archived }));
}

test('C6 finds its hand-off item in the archive', (t) => {
  const dir = tempDir(t);
  seedStore(dir, [], [{ id: 'itm_h', kind: 'question', resolvedAt: at(40) }]);
  write(dir, 'handoff-trace.jsonl', json([{ at: at(10), step: 'failed', item: 'itm_h' }]));
  const r = run(dir);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out.split('\n').find((l) => l.startsWith('C6 ')), /^C6 1 30 30 1 /);
});

test('C6 counts 0 minutes for an item still open at the window end, and reads a numeric resolvedAt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stopper-logs-'));
  try {
    write(dir, 'handoff-trace.jsonl', json([
      { at: at(10), step: 'failed', item: 'itm_open' },
      { at: at(20), step: 'letgo', item: 'itm_late' },
      { at: at(30), step: 'letgo', item: 'itm_num' },
      { at: at(40), step: 'granted', item: 'itm_num' },
    ]));
    const items = [{ id: 'itm_late', resolvedAt: at(700) }, { id: 'itm_num', resolvedAt: T0 + 50 * MIN }];
    const c6 = row(ledgerRows(sources(dir, items), window), 'C6');
    assert.equal(c6.count, 3);
    assert.equal(c6.minutes, 20);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rotations count once', (t) => {
  const dir = tempDir(t);
  write(dir, 'wrapper.log.old', [stamped(1)]);
  write(dir, 'wrapper.log', [stamped(2, 'ECONNREFUSED 127.0.0.1')]);
  write(dir, 'handoff-trace.jsonl.old', json([{ at: at(1), step: 'failed', item: 'x' }]));
  write(dir, 'handoff-trace.jsonl', json([{ at: at(2), step: 'letgo', item: 'y' }]));
  const rows = ledgerRows(sources(dir), window);
  assert.equal(row(rows, 'C7').count, 2);
  assert.equal(row(rows, 'C6').count, 2);
});

test('gap minutes per agent', (t) => {
  const dir = tempDir(t);
  write(dir, 'classifier.log', json([
    verdict(0, 'no-verdict'), verdict(5, 'no-verdict'), verdict(25, 'no-verdict'),
    verdict(3, 'no-verdict', 'pilot:b'), verdict(7, 'refused', 'pilot:b'),
  ]));
  const rows = ledgerRows(sources(dir), window);
  assert.equal(row(rows, 'C4').count, 4);
  assert.equal(row(rows, 'C4').minutes, 5); // a: 5 kept, 20 dropped; b's refused row is C8's and does not gap C4
  assert.equal(row(rows, 'C8').count, 1);
  assert.equal(row(rows, 'C8').minutes, 0);
});

test('C7 gaps are the log own, up to 10 minutes', (t) => {
  const dir = tempDir(t);
  write(dir, 'wrapper.log', [stamped(0), stamped(4), 'a continuation line', stamped(30), stamped(31, 'unrelated')]);
  const c7 = row(ledgerRows(sources(dir), window), 'C7');
  assert.equal(c7.count, 3);
  assert.equal(c7.minutes, 4);
});

test('missing and torn sources are named', (t) => {
  const dir = tempDir(t);
  seedStore(dir, []);
  write(dir, 'wrapper.log', [stamped(1), '2026-12-0', stamped(2)]);
  write(dir, 'tests/ledger.jsonl', ['{"where":"land"', ...json([{ where: 'land', exit: 1, minutes: 3, at: at(3) }])]);
  const r = run(dir);
  assert.equal(r.code, 0, r.err);
  const lines = r.out.split('\n');
  assert.match(lines.find((l) => l.startsWith('C4 ')), /^C4 missing classifier\.log /);
  assert.match(lines.find((l) => l.startsWith('C8 ')), /^C8 missing classifier\.log /);
  assert.match(lines.find((l) => l.startsWith('C7 ')), /^C7 2 /);
  assert.match(lines.find((l) => l.startsWith('C6 ')), /^C6 missing handoff-trace\.jsonl /);
  assert.match(lines.find((l) => l.startsWith('C5 ')), /^C5 1 3 - 1 /);
  assert.equal(lines.filter((l) => l.startsWith('skipped ')).join(), 'skipped 2 unreadable lines');
});

test('a torn line in a log shared by two kinds is counted once', (t) => {
  const dir = tempDir(t);
  seedStore(dir, []);
  write(dir, 'classifier.log', ['{"when"', ...json([verdict(1, 'refused')])]);
  assert.equal(run(dir).out.split('\n').filter((l) => l.startsWith('skipped ')).join(), 'skipped 1 unreadable lines');
});

test('a log that cannot be read for a reason other than its absence throws', (t) => {
  const dir = tempDir(t);
  seedStore(dir, []);
  fs.mkdirSync(path.join(dir, 'wrapper.log'));
  assert.throws(() => run(dir), (err) => typeof err.code === 'string' && err.code !== 'ENOENT');
});

test('the window start filters every log kind', (t) => {
  const dir = tempDir(t);
  const before = -1;
  write(dir, 'classifier.log', json([verdict(before, 'no-verdict'), verdict(1, 'no-verdict', 'pilot:z'), verdict(before, 'refused', 'pilot:y'), verdict(2, 'refused', 'pilot:x')]));
  write(dir, 'tests/ledger.jsonl', json([{ where: 'qa', exit: 1, minutes: 4, at: at(before) }, { where: 'qa', exit: 1, minutes: 6, at: at(1) }, { where: 'implementer', exit: 1, minutes: 9, at: at(1) }, { where: 'sync', exit: 0, minutes: 9, at: at(1) }]));
  write(dir, 'handoff-trace.jsonl', json([{ at: at(before), step: 'failed', item: 'p' }, { at: at(1), step: 'failed', item: 'q' }]));
  write(dir, 'wrapper.log', [stamped(before), stamped(1)]);
  const rows = ledgerRows(sources(dir), window);
  for (const id of ['C4', 'C5', 'C6', 'C7', 'C8']) assert.equal(row(rows, id).count, 1, id);
  assert.equal(row(rows, 'C5').minutes, 6);
});
