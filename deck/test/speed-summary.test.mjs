/**
 * rune-polish S4: `pilot speed` reads Rune's speed log and prints nearest-rank percentiles (spec 3).
 * The row template is a line captured from Rune's own writer (S3) on the user's machine, so the reader
 * is checked against the real producer's shape. Every file lives in a temp dir; nothing here touches
 * `~/.claude/pilot/`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { main, readRows, summarise } from '../speed-summary.mjs';

/** Captured from `rune-speed.jsonl` as Rune wrote it (S3). */
const CAPTURED =
  '{"at":"2026-12-02T19:13:58.376Z","action":"/create","postMs":125,"viewMs":9371,"healthMs":null,"storeBytes":null,"storeItems":null}';

const row = (over) => ({ ...JSON.parse(CAPTURED), ...over });
const line = (over) => JSON.stringify(row(over));

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-summary-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('percentiles are nearest-rank', () => {
  // Shuffled, so the sort is the summary's own.
  const values = Array.from({ length: 100 }, (_, i) => ((i * 37) % 100) + 1);
  const s = summarise(values.map((postMs) => row({ postMs })));
  assert.equal(s.count, 100);
  assert.deepEqual(s.fields.postMs, { p50: 50, p95: 95, max: 100, missing: 0 });
});

test('a missing view is counted, not zeroed', () => {
  const rows = [row({ viewMs: null }), row({ viewMs: 30 }), row({ viewMs: null }), row({ viewMs: 10 }), row({ viewMs: 20 })];
  const s = summarise(rows);
  assert.deepEqual(s.fields.viewMs, { p50: 20, p95: 30, max: 30, missing: 2 });
});

test('a field with no number anywhere reports nulls, not zeros', () => {
  const s = summarise([row({ healthMs: null })]);
  assert.deepEqual(s.fields.healthMs, { p50: null, p95: null, max: null, missing: 1 });
});

test('the store is the newest row', () => {
  const s = summarise([row({ storeBytes: 10, storeItems: 1 }), row({ storeBytes: 20, storeItems: 2 })]);
  assert.deepEqual(s.store, { bytes: 20, items: 2 });
  assert.deepEqual(summarise([]).store, { bytes: null, items: null });
});

test('a torn last line is skipped', (t) => {
  const dir = tempDir(t);
  const torn = line({ postMs: 3 }).slice(0, 40);
  fs.writeFileSync(path.join(dir, 'rune-speed.jsonl'), `${line({ postMs: 1 })}\n${line({ postMs: 2 })}\n${torn}`);
  const rows = readRows(dir);
  assert.deepEqual(rows.map((r) => r.postMs), [1, 2]);
  assert.equal(rows.skipped, 1);
});

test('the rotated file is read first and only the last N rows are kept', (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'rune-speed.1.jsonl'), `${line({ postMs: 1 })}\n${line({ postMs: 2 })}\n`);
  fs.writeFileSync(path.join(dir, 'rune-speed.jsonl'), `${line({ postMs: 3 })}\n${line({ postMs: 4 })}\n`);
  assert.deepEqual(readRows(dir).map((r) => r.postMs), [1, 2, 3, 4]);
  assert.deepEqual(readRows(dir, 3).map((r) => r.postMs), [2, 3, 4]);
});

test('a line that parses but is not an object is skipped', (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'rune-speed.jsonl'), `[]\nnull\n42\n${line({ postMs: 7 })}\n`);
  const rows = readRows(dir);
  assert.deepEqual(rows.map((r) => r.postMs), [7]);
  assert.equal(rows.skipped, 3);
});

/** `main` with its streams captured. */
function speed(args, dir) {
  let out = '';
  let err = '';
  const code = main(args, { dir, out: { write: (s) => { out += s; } }, err: { write: (s) => { err += s; } } });
  return { code, out, err };
}

test('pilot speed refuses a --last that is not a whole number of 1 or more', (t) => {
  const dir = tempDir(t);
  for (const args of [['--last', '0'], ['--last', 'abc'], ['--last=5'], ['--last'], ['--last', '-3'], ['extra']]) {
    const r = speed(args, dir);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /^usage: pilot speed \[--last N\]/);
    assert.equal(r.out, '');
  }
});

test('pilot speed prints four lines over the last N rows', (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'rune-speed.jsonl'), [1, 2, 3, 4].map((postMs) => line({ postMs })).join('\n'));
  const r = speed(['--last', '3'], dir);
  assert.equal(r.code, 0);
  const lines = r.out.trimEnd().split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'postMs p50 3 ms p95 4 ms max 4 ms (3 rows, 0 missing)');
  assert.doesNotMatch(r.out, /\/create/);
});

test('a log of only unreadable lines says so, not empty', (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'rune-speed.jsonl'), '{"at":"tor\nnot json\n');
  const r = speed([], dir);
  assert.equal(r.code, 0);
  assert.match(r.out, /no speed rows yet .*\(2 unreadable lines skipped\)/);
});

test('no log yet reads as no rows', (t) => {
  const rows = readRows(tempDir(t));
  assert.deepEqual([...rows], []);
  assert.equal(rows.skipped, 0);
});

test('a log that cannot be read for any reason but absence is an error, not no rows', (t) => {
  const dir = tempDir(t);
  // A directory where the log goes: the read fails with EISDIR, which must not read as an empty log.
  fs.mkdirSync(path.join(dir, 'rune-speed.jsonl'));
  assert.throws(() => readRows(dir), { code: 'EISDIR' });
});

/** An archive row as `archive_built` writes it (deck/rune/src/speed.rs). */
const archiveRow = (buildMs) => ({ at: '2026-12-16T10:00:00.000Z', action: 'archive-view', buildMs, viewBytes: 5000 });

test('archive builds are summarised apart from presses', () => {
  const presses = [row({ postMs: 10 }), row({ postMs: 20 })];
  const builds = Array.from({ length: 100 }, (_, i) => archiveRow(((i * 37) % 100) + 1));
  const s = summarise([...presses, ...builds]);
  assert.deepEqual(s.archive, { n: 100, p50: 50, p95: 95 });
  assert.equal(s.count, 2, 'archive rows are not presses');
  assert.deepEqual(s.fields, summarise(presses).fields);
  assert.equal(summarise(presses).archive, null);
});

test('pilot speed prints an archive line over archive rows only', (t) => {
  const dir = tempDir(t);
  const rows = [line({ postMs: 5 }), ...[30, 10, 20].map((ms) => JSON.stringify(archiveRow(ms)))];
  fs.writeFileSync(path.join(dir, 'rune-speed.jsonl'), rows.join('\n'));
  const lines = speed([], dir).out.trimEnd().split('\n');
  assert.equal(lines.length, 5);
  assert.equal(lines[0], 'postMs p50 5 ms p95 5 ms max 5 ms (1 rows, 0 missing)');
  assert.equal(lines[4], 'archive build p50 20 ms p95 30 ms (3 builds)');
});

test('the pilot speed command exits 2 on a usage error', (t) => {
  const dir = tempDir(t);
  const cli = fileURLToPath(new URL('../../bin/pilot.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [cli, 'speed', '--last', '0'], {
    encoding: 'utf8',
    env: { ...process.env, PILOT_DECK_DIR: dir, PILOT_DECK_NO_START: '1' },
  });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /^usage: pilot speed \[--last N\]/);
  assert.equal(r.stdout, '');
});
