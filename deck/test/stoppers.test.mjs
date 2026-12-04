/**
 * `pilot stoppers` (stoppers-recount S2): C1 over the store union in a window, read-only, numbers and labels only.
 * Every store here is synthetic, seeded in a temp dir; the real store's numbers are QA's, on a temp copy (L6).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { main } from '../stoppers.mjs';
import { ledgerRows } from '../stopper-kinds.mjs';

const MIN = 60_000;
const HOUR = 60 * MIN;
const W1 = ['--from', '2026-11-21T11:59:00Z', '--to', '2026-12-03T12:00:00Z'];

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stoppers-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** An answered blocking question, posted at `posted`, the user's first reply at `replied` (ISO strings). */
const question = (id, posted, replied, extra = {}) => ({
  id,
  kind: 'question',
  blocking: true,
  title: 'q',
  body: 'b',
  postedAt: posted,
  resolvedAt: replied,
  replies: [{ from: 'user', text: 'yes', repliedAt: replied }],
  ...extra,
});

const writeJson = (dir, name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));

const sink = () => {
  let text = '';
  return { write: (chunk) => { text += chunk; return true; }, get text() { return text; } };
};

function run(argv, dir) {
  const out = sink();
  const err = sink();
  const code = main(argv, { dir, out, err });
  return { code, out: out.text, err: err.text };
}

/** Spec 1's seeded store: a only archived, b only live, c in both, d only in files the recount never reads. */
function unionStore(t) {
  const dir = tempDir(t);
  const a = question('itm_a', '2026-12-01T10:00:00Z', '2026-12-01T10:10:00Z');
  const b = question('itm_b', '2026-12-01T11:00:00Z', '2026-12-01T11:20:00Z');
  const c = question('itm_c', '2026-12-01T12:00:00Z', '2026-12-01T12:30:00Z', { options: ['yes', 'no'], recommended: 'yes' });
  const d = question('itm_d', '2026-12-01T13:00:00Z', '2026-12-01T13:40:00Z');
  writeJson(dir, 'deck.json', { items: [b, c], records: [] });
  writeJson(dir, 'deck.archive-2026-11.json', { items: [a, c] });
  for (const name of ['deck.json.bak', 'deck.v3-2026-11-30.json', 'deck.json.replaced-2026-11-21']) writeJson(dir, name, { items: [d] });
  return dir;
}

const c1Line = (text) => text.split('\n').find((line) => line.startsWith('C1 '));

test('C1 counts each answered blocking question once across live and archive', (t) => {
  const r = run(W1, unionStore(t));
  assert.equal(r.code, 0, r.err);
  assert.match(c1Line(r.out), /^C1 3 60 60 0 /);
});

const sources = (items) => ({ items, records: [] });
const c1 = (rows) => rows.find((row) => row.id === 'C1');

test('the window start filters C1', () => {
  const to = Date.parse('2026-12-03T12:00:00Z');
  const window = { from: Date.parse('2026-12-01T00:00:00Z'), to };
  const iso = (ms) => new Date(ms).toISOString();
  const before = question('itm_old', '2026-11-30T22:00:00Z', '2026-11-30T23:00:00Z');
  const inside = question('itm_in', iso(to - 23 * HOUR - 15 * MIN), iso(to - 23 * HOUR));
  const row = c1(ledgerRows(sources([before, inside]), window));
  assert.equal(row.count, 1);
  assert.equal(row.minutes, 15);
  assert.equal(row.last24, 1);

  const older = question('itm_25h', iso(to - 25 * HOUR - 15 * MIN), iso(to - 25 * HOUR));
  assert.equal(c1(ledgerRows(sources([older]), window)).last24, 0);
});

test('overlapping waits on one ticket union once', () => {
  const window = { from: Date.parse('2026-12-01T00:00:00Z'), to: Date.parse('2026-12-02T00:00:00Z') };
  const one = question('itm_x', '2026-12-01T10:00:00Z', '2026-12-01T10:10:00Z', { ticket: 'itm_t1' });
  const two = question('itm_y', '2026-12-01T10:00:00Z', '2026-12-01T10:20:00Z', { ticket: 'itm_t1' });
  const row = c1(ledgerRows(sources([one, two]), window));
  assert.equal(row.minutes, 30);
  assert.equal(row.union, 20);
});

test('C1 keeps the window bounds and only a user reply after the post', () => {
  const window = { from: Date.parse('2026-12-01T10:00:00Z'), to: Date.parse('2026-12-02T10:00:00Z') };
  const atFrom = question('itm_f', '2026-12-01T09:50:00Z', '2026-12-01T10:00:00Z');
  const atTo = question('itm_t', '2026-12-02T09:55:00Z', '2026-12-02T10:00:00Z');
  const plain = question('itm_p', '2026-12-01T11:00:00Z', '2026-12-01T11:05:00Z', { blocking: false });
  const crew = question('itm_c', '2026-12-01T11:00:00Z', '2026-12-01T11:05:00Z');
  crew.replies[0].from = 'pilot';
  const skewed = question('itm_s', '2026-12-01T12:00:00Z', '2026-12-01T11:00:00Z');
  const row = c1(ledgerRows(sources([atFrom, atTo, plain, crew, skewed]), window));
  assert.deepEqual([row.count, row.minutes, row.union, row.last24], [2, 15, 15, 1]);
});

/** Every file under `dir` with its sha256 and mtime, sorted by name. */
function snapshot(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath ?? entry.path, entry.name);
      const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      return `${path.relative(dir, file)} ${hash} ${fs.statSync(file).mtimeMs}`;
    })
    .sort();
}

const cli = fileURLToPath(new URL('../../bin/pilot.mjs', import.meta.url));
const spawnStoppers = (argv, dir) => spawnSync(process.execPath, [cli, 'stoppers', ...argv], {
  encoding: 'utf8',
  env: { ...process.env, PILOT_DECK_DIR: dir, PILOT_DECK_NO_START: '1' },
});

for (const argv of [W1, [...W1, '--blocking']]) {
  test(`the store dir is untouched: ${argv.slice(4).join(' ') || 'plain'}`, (t) => {
    const dir = unionStore(t);
    const before = snapshot(dir);
    const r = spawnStoppers(argv, dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(c1Line(r.stdout), /^C1 3 /);
    if (argv.includes('--blocking')) {
      assert.deepEqual(r.stdout.trimEnd().split('\n').slice(-2), [
        'Blocked posted 0 answered 0 waited 0 dueUnflagged 0 matchRec 0 savedMin 0',
        'decision posted 3 answered 3 waited 60 dueUnflagged 1 matchRec 1 savedMin 10',
      ]);
    }
    assert.deepEqual(snapshot(dir), before);
  });
}

test('a torn month archive is named on stderr', (t) => {
  const dir = unionStore(t);
  fs.writeFileSync(path.join(dir, 'deck.archive-2026-11.json'), '{"items": [');
  const r = spawnStoppers(W1, dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /deck\.archive-2026-11\.json/);
});

test('no item text is printed', (t) => {
  const dir = tempDir(t);
  const marker = 'MARKER-7f3a';
  const item = question('itm_m', '2026-12-01T10:00:00Z', '2026-12-01T10:10:00Z', { title: marker, body: marker });
  item.replies[0].text = marker;
  writeJson(dir, 'deck.json', { items: [item], records: [{ record: { friction: [{ what: marker }] } }] });
  const r = run(W1, dir);
  assert.equal(r.code, 0, r.err);
  assert.match(c1Line(r.out), /^C1 1 /);
  assert.equal((r.out + r.err).split(marker).length - 1, 0);
});

test('bad windows are usage errors', (t) => {
  const dir = unionStore(t);
  for (const argv of [
    ['--from', '2026-11-21T11:59:00Z'],
    ['--from', 'x', '--to', '2026-12-03T12:00:00Z'],
    ['--from', '2026-12-03T12:00:00Z', '--to', '2026-12-03T12:00:00Z'],
    ['--from', '2026-12-04T12:00:00Z', '--to', '2026-12-03T12:00:00Z'],
  ]) {
    const r = run(argv, dir);
    assert.equal(r.code, 2, argv.join(' '));
    assert.match(r.err, /^usage: pilot stoppers --from <iso> --to <iso>/);
    assert.equal(r.out, '');
  }
});

test('a missing deck.json is named', (t) => {
  const r = run(W1, tempDir(t));
  assert.equal(r.code, 1);
  assert.match(r.err, /missing deck\.json/);
  assert.equal(r.out, '');
});
