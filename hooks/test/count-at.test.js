#!/usr/bin/env node
/**
 * Slice S3 of handoff-rate: the guard's count for a directory (`countAt`), the lookup the deck's
 * posted row and the chain share. Every test passes its snapshot, or takes a scratch home, so the
 * real ~/.claude/context-usage-state.json is never read.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const guard = require('../context-size-guard.js');

const DIR = path.join(os.tmpdir(), 'Pilot-Count-At', 'repo');
const AT = '2026-12-08T10:00:00.000Z';

function snapshot(key, entry) {
  return { decks: { [key]: entry } };
}

test('the guard\'s count for a directory', function () {
  const win = process.platform === 'win32';
  const spelled = (win ? DIR.toLowerCase() : DIR).split(path.sep).join('/') + '/';
  const read = snapshot(spelled, { ctx: 23, tokens: 231000, window: 1000000, at: AT, session_id: 's1' });
  assert.deepStrictEqual(guard.countAt(DIR, read), { used: 231000, size: 1000000, at: AT }, 'a samePath spelling finds the entry');
  if (!win) {
    const cased = snapshot(DIR.toLowerCase().split(path.sep).join('/') + '/', { tokens: 1, at: AT });
    assert.strictEqual(guard.countAt(DIR, cased), null, 'on POSIX a case-changed key is another directory');
  }
  assert.deepStrictEqual(guard.countAt(DIR, snapshot(DIR, { tokens: 5000, at: AT })), { used: 5000, size: null, at: AT },
    'no window is the flat marks');
});

test('no entry, no count, no snapshot: no count', function (t) {
  assert.strictEqual(guard.countAt(path.join(DIR, 'elsewhere'), snapshot(DIR, { tokens: 1, at: AT })), null, 'no entry');
  assert.strictEqual(guard.countAt(DIR, snapshot(DIR, { ctx: 5, at: AT })), null, 'a percentage is not a count');
  assert.strictEqual(guard.countAt(DIR, snapshot(DIR, { tokens: 'many', at: AT })), null, 'a count that is not a number');
  assert.strictEqual(guard.countAt(DIR, { ctx: 99 }), null, 'no decks map');
  assert.strictEqual(guard.countAt(DIR, null), null, 'a null snapshot');

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-count-at-'));
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  t.after(function () {
    for (const name of Object.keys(before)) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  assert.strictEqual(guard.countAt(DIR), null, 'no snapshot file');
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'context-usage-state.json'),
    JSON.stringify(snapshot(DIR, { tokens: 7000, window: 200000, at: AT })));
  assert.deepStrictEqual(guard.countAt(DIR), { used: 7000, size: 200000, at: AT }, 'the snapshot file is read when none is given');
});

test('an entry with no at gives a null at, never a made-up time', function () {
  assert.deepStrictEqual(guard.countAt(DIR, snapshot(DIR, { tokens: 9 })), { used: 9, size: null, at: null });
});
