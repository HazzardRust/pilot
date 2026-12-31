/**
 * compaction-trial S1: the comparison (`deck/compactions.mjs`), over a trace and transcripts made of rows real sessions
 * wrote (`lib/session-rows.mjs`).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { compare, comparisonDue, main } from '../compactions.mjs';
import { boundary, call, clearedFrom, writeSession } from './lib/session-rows.mjs';

const id = (n) => `3cab93a1-875a-4fce-8a23-${String(n).padStart(12, '0')}`;
const at = (minute) => new Date(Date.UTC(2026, 11, 30, 17, minute)).toISOString();
const row = (step, item, session, minute, more) => ({ at: at(minute), step, kind: 'handoff', item, session, ...more });

/** A trace folder and a projects folder of this test's own. */
function machine(t, rows) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-compactions-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const args = { traceDir: path.join(root, 'trace'), projectsRoot: path.join(root, 'projects') };
  fs.mkdirSync(args.traceDir);
  const trace = (more) => fs.writeFileSync(path.join(args.traceDir, 'handoff-trace.jsonl'), more.map((one) => `${JSON.stringify(one)}\n`).join(''));
  trace(rows);
  return { args, trace, session: (n, entries) => writeSession(path.join(args.projectsRoot, 'C--repo'), entries, id(n)) };
}

const later = (sizes) => sizes.map((size) => call(size));
const ELEVEN = [40_000, 41_000, 42_000, 43_000, 44_000, 45_000, 46_000, 47_000, 48_000, 49_000, 50_000];

test('compare counts each side from the stretches around the reset', (t) => {
  const { args, session } = machine(t, [
    row('handed', 'itm_a1', id(2), 10), // a clear: session 1, then 2
    row('handed', 'itm_a2', id(3), 11), // a clear under the advisory mark: not compared
    row('handed', 'itm_a3', id(99), 12), // its transcript is gone
    row('handed', 'itm_b1', id(4), 20), // the trial's first compaction
    row('compacted', 'itm_b1', id(4), 20, { tokens: 230_000 }),
    row('handed', 'itm_a4', id(5), 40), // a clear inside the trial: a third fill, not compared
    row('compacted', 'itm_b2', id(98), 41, { tokens: 230_000 }),
  ]);
  session(1, [call(100_000, { file: 'C:\\r\\a.md' }), call(150_000, { file: 'C:/r/b.md' }), call(240_000)]);
  session(2, [clearedFrom(id(1), id(2)), call(30_000, { file: 'C:/r/A.md' }), call(31_000, { file: 'C:/r/new.md' }), call(32_000, { file: 'C:/r/a.md', isSidechain: true })]);
  session(6, [call(90_000)]);
  session(3, [clearedFrom(id(6), id(3)), call(30_000)]);
  session(4, [
    call(120_000, { file: 'C:/r/old.md' }), boundary('auto', at(5)),
    call(130_000, { file: 'C:/r/a.md' }), call(231_000), boundary('manual', at(19)),
    call(ELEVEN[0], { file: 'C:/r/a.md' }), call(ELEVEN[1], { file: 'C:/r/old.md' }), ...later(ELEVEN.slice(2)),
    boundary('manual', at(30)), call(35_000, { file: 'C:/r/a.md' }),
  ]);
  session(5, [clearedFrom(id(4), id(5)), call(30_000)]);

  const { compactions, clears } = compare(args);
  const counts = ({ item, before, first, later: at11, again }) => ({ item, before, first, at11, again });

  assert.deepEqual(clears.rows.map(counts), [{ item: 'itm_a1', before: 240_000, first: 30_000, at11: null, again: 1 }]);
  assert.equal(clears.missing, 1);
  assert.deepEqual(compactions.rows.map(counts), [{ item: 'itm_b1', before: 231_000, first: 40_000, at11: 50_000, again: 1 }]);
  assert.equal(compactions.missing, 1);
});

test('the comparison is due at 10 compactions, until it has been printed', (t) => {
  const rows = Array.from({ length: 10 }, (_, n) => row('compacted', `itm_c${n}`, id(50), n));
  const { args, trace } = machine(t, rows.slice(0, 9));
  const said = [];
  const print = () => main([], { ...args, out: (text) => said.push(text) });

  assert.equal(comparisonDue(args), false);
  assert.equal(print(), 0);
  trace(rows);
  assert.equal(comparisonDue(args), true, 'a print before it was due does not settle it');
  assert.equal(print(), 0);
  assert.equal(comparisonDue(args), false);
});

test('with no trace there is nothing to compare, and it says when there will be', (t) => {
  const { args } = machine(t, []);
  const said = [];
  assert.equal(main([], { traceDir: path.join(args.traceDir, 'none'), projectsRoot: path.join(args.projectsRoot, 'none'), out: (text) => said.push(text) }), 0);
  assert.equal(said[0], '0 compactions so far; the comparison is due at 10');
});
