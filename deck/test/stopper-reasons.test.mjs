/**
 * C7's reason line (stoppers-reasons S1, L2, L3, L5): each in-window C7 line reads one fixed code, the tally is the
 * window's with rotations, most common first, and no log text reaches stdout. The wrapper.log lines are copied, stamp
 * aside, from a live wrapper.log (2026-11-20..12-02), and the trace row from a live `deck started` row the daemon
 * writes at boot; `OTHER` and the `granted` row are typed, since the live logs hold no line of either shape. No deck
 * is stood up here.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main } from '../stoppers.mjs';
import { ledgerRows } from '../stopper-kinds.mjs';
import { readLogs } from '../stopper-logs.mjs';

const SEC = 1000;
const MIN = 60 * SEC;
const T0 = Date.parse('2026-12-01T10:00:00Z');
const stamp = (ms) => new Date(T0 + ms).toISOString();
const window = { from: T0, to: T0 + 600 * MIN };
const ARGV = ['--from', stamp(0), '--to', stamp(600 * MIN)];

const REFUSED = 'lane: deck read failed (connect ECONNREFUSED 127.0.0.1:4321)';
const TIMEOUT = 'mod: no clear 5480 (the deck did not answer: TimeoutError after 5022 ms)';
const OTHER = 'mod: no clear 5480 (the deck did not answer: socket hang up)';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stopper-reasons-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'deck.json'), JSON.stringify({ items: [], records: [] }));
  return dir;
}

const write = (dir, name, lines) => fs.writeFileSync(path.join(dir, name), `${lines.join('\n')}\n`);
const wrapper = (ms, text) => `${stamp(ms)} ${text}`;
const started = (ms) => JSON.stringify({ at: stamp(ms), step: 'deck started', version: '0.9.11', root: 'C:\\plugins\\pilot\\0.9.11' });
const traceBegins = (ms) => JSON.stringify({ at: stamp(ms), step: 'granted', item: 'itm_a' });
const sink = () => {
  let text = '';
  return { write: (chunk) => { text += chunk; return true; }, get text() { return text; } };
};
const run = (dir, argv = ARGV) => {
  const out = sink();
  const err = sink();
  const code = main(argv, { dir, out, err });
  assert.equal(code, 0, err.text);
  return out.text.split('\n');
};
const reasonsOf = (lines) => lines.find((l) => l.startsWith('C7 reasons'));

test('a refusal just before a deck start reads deck starting', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl', [traceBegins(0), started(60 * MIN)]);
  write(dir, 'wrapper.log', [wrapper(60 * MIN - 2 * SEC, REFUSED), wrapper(61 * MIN, REFUSED)]);
  assert.equal(reasonsOf(run(dir)), 'C7 reasons deck refused 1, deck starting 1');
});

test('the boot window is 5000 ms inclusive, and only a start after the refusal counts', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl', [traceBegins(0), started(60 * MIN), started(120 * MIN)]);
  write(dir, 'wrapper.log', [
    wrapper(60 * MIN - 5 * SEC, REFUSED), // exactly 5000 ms before: starting
    wrapper(120 * MIN - 5 * SEC - 1, REFUSED), // 5001 ms before: refused
    wrapper(120 * MIN + 1 * SEC, REFUSED), // after the start: refused
  ]);
  assert.equal(reasonsOf(run(dir)), 'C7 reasons deck refused 2, deck starting 1');
});

test('a timeout and an unknown failure get their codes', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl', [traceBegins(0)]);
  write(dir, 'wrapper.log', [wrapper(10 * MIN, TIMEOUT), wrapper(20 * MIN, OTHER)]);
  const line = reasonsOf(run(dir));
  assert.match(line, /deck timeout 1/);
  assert.match(line, /deck error 1/);
});

test('a refusal before the trace began is unrecorded, and still counted', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl', [traceBegins(30 * MIN), started(90 * MIN)]);
  write(dir, 'wrapper.log', [wrapper(30 * MIN - 1 * SEC, REFUSED)]);
  const lines = run(dir);
  assert.equal(reasonsOf(lines), 'C7 reasons unrecorded 1');
  assert.match(lines.find((l) => l.startsWith('C7 ') && !l.startsWith('C7 reasons')), /^C7 1 /);
});

test('a refusal just before the trace\'s first row, itself a deck start, reads deck starting', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl', [started(30 * MIN)]);
  write(dir, 'wrapper.log', [wrapper(30 * MIN - 1 * SEC, REFUSED), wrapper(20 * MIN, REFUSED)]);
  assert.equal(reasonsOf(run(dir)), 'C7 reasons deck starting 1, unrecorded 1');
});

test('with no trace file every refusal is unrecorded and C7 stays counted', (t) => {
  const dir = tempDir(t);
  write(dir, 'wrapper.log', [wrapper(10 * MIN, REFUSED)]);
  const lines = run(dir);
  assert.equal(reasonsOf(lines), 'C7 reasons unrecorded 1');
  assert.match(lines.find((l) => l.startsWith('C7 ') && !l.startsWith('C7 reasons')), /^C7 1 /);
});

test('the tally is the window\'s, most common first, rotations read', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl', [traceBegins(-120 * MIN)]);
  write(dir, 'wrapper.log.old', [wrapper(-60 * MIN, REFUSED), wrapper(5 * MIN, TIMEOUT), wrapper(6 * MIN, TIMEOUT)]);
  write(dir, 'wrapper.log', [wrapper(50 * MIN, REFUSED), wrapper(70 * MIN, TIMEOUT), wrapper(700 * MIN, TIMEOUT)]);
  const c7 = ledgerRows({ items: [], records: [], logs: readLogs(dir) }, window).find((r) => r.id === 'C7');
  assert.deepEqual(c7.reasons, [{ group: null, count: 4, by: [{ reason: 'deck timeout', count: 3 }, { reason: 'deck refused', count: 1 }] }]);
  assert.equal(c7.count, 4);
});

test('ties sort by name', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl', [traceBegins(0)]);
  write(dir, 'wrapper.log', [wrapper(10 * MIN, TIMEOUT), wrapper(20 * MIN, OTHER), wrapper(30 * MIN, REFUSED)]);
  assert.equal(reasonsOf(run(dir)), 'C7 reasons deck error 1, deck refused 1, deck timeout 1');
});

test('no log text and no empty line', (t) => {
  const dir = tempDir(t);
  const marker = 'MARKER-7f3a';
  write(dir, 'handoff-trace.jsonl', [traceBegins(0)]);
  write(dir, 'wrapper.log', [wrapper(10 * MIN, `${REFUSED} ${marker}`), wrapper(20 * MIN, `the deck did not answer: ${marker}`)]);
  const lines = run(dir);
  assert.ok(reasonsOf(lines), 'a C7 reasons line is printed');
  assert.ok(!lines.join('\n').includes(marker));
  assert.ok(!lines.join('\n').includes('ECONNREFUSED'));

  const empty = run(dir, ['--from', stamp(300 * MIN), '--to', stamp(400 * MIN)]);
  assert.equal(reasonsOf(empty), undefined);
  assert.match(empty.find((l) => l.startsWith('C7 ')), /^C7 0 /);
});

// C6 (S2): a trace row is tagged with its step and a shape-checked reason. The row shapes are typed from the writer's
// documented fields (at, step, item, reason); the live trace holds no reason-carrying row yet.
const traced = (ms, step, reason, item = 'itm_a') => JSON.stringify({ at: stamp(ms), step, item, ...(reason === undefined ? {} : { reason }) });
const c6lines = (lines) => lines.filter((l) => l.startsWith('C6 '));

test('letgo and failed are counted apart', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl', [
    ...[1, 2, 3, 4, 5].map((n) => traced(n * MIN, 'letgo', 'idle')),
    traced(10 * MIN, 'failed', 'deck timeout'),
    traced(11 * MIN, 'failed', 'deck timeout'),
    traced(12 * MIN, 'failed', 'stalled before handed'),
  ]);
  const lines = c6lines(run(dir));
  assert.match(lines[0], /^C6 8 /);
  assert.equal(lines[1], 'C6 reasons letgo 5 (idle 5); failed 3 (deck timeout 2, stalled before handed 1)');
});

test('an old-shape row is unrecorded', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl', [traced(5 * MIN, 'failed')]);
  assert.equal(c6lines(run(dir))[1], 'C6 reasons failed 1 (unrecorded 1)');
});

test('a reason off the shape is unrecorded, not printed', (t) => {
  const dir = tempDir(t);
  const marker = 'MARKER-9c2e';
  write(dir, 'handoff-trace.jsonl', [traced(5 * MIN, 'failed', `Deck Said: ${marker}`)]);
  const lines = run(dir);
  assert.equal(c6lines(lines)[1], 'C6 reasons failed 1 (unrecorded 1)');
  assert.ok(!lines.join('\n').includes(marker));
});

test('the commoner reason comes first across rotations', (t) => {
  const dir = tempDir(t);
  write(dir, 'handoff-trace.jsonl.old', [traced(-60 * MIN, 'failed', 'closed'), traced(5 * MIN, 'failed', 'cooldown')]);
  write(dir, 'handoff-trace.jsonl', [traced(50 * MIN, 'failed', 'cooldown')]);
  const wide = { from: T0 - 120 * MIN, to: window.to };
  const c6 = ledgerRows({ items: [], records: [], logs: readLogs(dir) }, wide).find((r) => r.id === 'C6');
  assert.deepEqual(c6.reasons, [{ group: 'failed', count: 3, by: [{ reason: 'cooldown', count: 2 }, { reason: 'closed', count: 1 }] }]);
});
