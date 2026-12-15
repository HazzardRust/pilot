#!/usr/bin/env node
/**
 * Slice S3 of handoff-rate: the guard's count for a directory (`countAt`), the lookup the deck's
 * posted row and the chain share; status-line-truth S2 picks the entry by its run's owners. Every
 * test passes its snapshot, or points PILOT_USAGE_FILE at a scratch file, so the real
 * ~/.claude/context-usage-state.json is never read.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const guard = require('../context-size-guard.js');

const DIR = path.join(os.tmpdir(), 'Pilot-Count-At', 'repo');
const A = 'sess-a';
const B = 'sess-b';

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const AT = ago(60000);

/** One session's entry in `dir`, as the status line writes it. */
function snapshot(id, entry, dir) {
  return { decks: { [id]: Object.assign({ dir: dir === undefined ? DIR : dir }, entry) } };
}

test('the guard\'s count for a directory', function () {
  const win = process.platform === 'win32';
  const spelled = (win ? DIR.toLowerCase() : DIR).split(path.sep).join('/') + '/';
  const read = snapshot(A, { ctx: 23, tokens: 231000, window: 1000000, at: AT }, spelled);
  assert.deepStrictEqual(guard.countAt(DIR, read), { used: 231000, size: 1000000, at: AT }, 'a samePath spelling finds the entry');
  if (!win) {
    const cased = snapshot(A, { tokens: 1, at: AT }, DIR.toLowerCase());
    assert.strictEqual(guard.countAt(DIR, cased), null, 'on POSIX a case-changed dir is another directory');
  }
  assert.deepStrictEqual(guard.countAt(DIR, snapshot(A, { tokens: 5000, at: AT })), { used: 5000, size: null, at: AT },
    'no window is the flat marks');
});

test('the chain reads the finishing session', function () {
  const marks = guard.marksFor(1000000);
  const read = {
    decks: {
      [A]: { dir: DIR, tokens: marks.advisory - 1, window: 1000000, at: ago(60000) },
      [B]: { dir: DIR, tokens: marks.advisory + 50000, window: 1000000, at: ago(1000) },
    },
  };
  assert.deepStrictEqual(guard.countAt(DIR, read, { owners: [A], owned: [A, B] }),
    { used: marks.advisory - 1, size: 1000000, at: read.decks[A].at }, 'the owner\'s count, not the newer sibling\'s');
  assert.strictEqual(guard.pastAdvisoryAt(DIR, read, { owners: [A], owned: [A, B] }), false, 'and the owner is under the mark');
  assert.strictEqual(guard.pastAdvisoryAt(DIR, read, { owners: [B], owned: [A, B] }), true, 'the sibling\'s own run reads its own');
});

test('no entry, no count, no snapshot: no count', function (t) {
  assert.strictEqual(guard.countAt(path.join(DIR, 'elsewhere'), snapshot(A, { tokens: 1, at: AT })), null, 'no entry');
  assert.strictEqual(guard.countAt(DIR, snapshot(A, { ctx: 5, at: AT })), null, 'a percentage is not a count');
  assert.strictEqual(guard.countAt(DIR, snapshot(A, { tokens: 'many', at: AT })), null, 'a count that is not a number');
  assert.strictEqual(guard.countAt(DIR, { decks: { [DIR]: { tokens: 9, at: AT } } }), null, 'an old folder-keyed entry');
  assert.strictEqual(guard.countAt(DIR, snapshot(A, { tokens: 9 })), null, 'an entry with no time on it');
  assert.strictEqual(guard.countAt(DIR, snapshot(A, { tokens: 9, at: ago(13 * 3600000) })), null, 'past the window');
  assert.strictEqual(guard.countAt(DIR, { ctx: 99 }), null, 'no decks map');
  assert.strictEqual(guard.countAt(DIR, null), null, 'a null snapshot');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-count-at-'));
  const file = path.join(dir, 'usage.json');
  const before = process.env.PILOT_USAGE_FILE;
  process.env.PILOT_USAGE_FILE = file;
  t.after(function () {
    if (before === undefined) delete process.env.PILOT_USAGE_FILE;
    else process.env.PILOT_USAGE_FILE = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  assert.strictEqual(guard.countAt(DIR), null, 'no snapshot file');
  fs.writeFileSync(file, JSON.stringify(snapshot(A, { tokens: 7000, window: 200000, at: AT })));
  assert.deepStrictEqual(guard.countAt(DIR), { used: 7000, size: 200000, at: AT }, 'the snapshot file is read when none is given');
});
