#!/usr/bin/env node
/**
 * Tests for `hooks/lib/usage-state.js` through the callers that use it: what the
 * status line writes, and that the deck reads the file the writer wrote.
 *
 * Run with: node --test hooks/test/usage-state.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const STATUSLINE = path.join(__dirname, '..', 'context-usage-statusline.js');
const statusline = require('../context-usage-statusline.js');

const NO_LIMITS = { session: null, weekly: null };
const epoch = (ms) => Math.floor(ms / 1000);
const HOUR = 60 * 60 * 1000;

function aScratchDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the writer keeps the freshest reading', function () {
  const resetsAt = epoch(Date.now() + 2 * HOUR);
  const stored = { session: { pct: 85, resetsAt }, weekly: null };

  const lower = statusline.buildState(stored, null, { session: { pct: 40, resetsAt }, weekly: null });
  assert.deepStrictEqual(lower.session, { pct: 85, resetsAt }, 'same window: the higher reading stays');

  const nextWindow = epoch(Date.now() + 7 * HOUR);
  const later = statusline.buildState(stored, null, { session: { pct: 3, resetsAt: nextWindow }, weekly: null });
  assert.deepStrictEqual(later.session, { pct: 3, resetsAt: nextWindow }, 'a later window wins at any reading');

  const expired = { session: { pct: 85, resetsAt: epoch(Date.now() - 1000) }, weekly: null };
  assert.strictEqual(statusline.buildState(expired, null, NO_LIMITS).session, null, 'a past window with no reading is gone');
});

test('a limit with no reset time stays', function () {
  const stored = { session: { pct: 50, resetsAt: null }, weekly: null };
  assert.deepStrictEqual(statusline.buildState(stored, null, NO_LIMITS).session, { pct: 50, resetsAt: null });
});

const usageState = require('../lib/usage-state.js');

const FOLDER = path.join(os.tmpdir(), 'usage-state-folder');
const A = '2979bd59-0000-4000-8000-00000000000a';
const B = '2979bd59-0000-4000-8000-00000000000b';
const C = '2979bd59-0000-4000-8000-00000000000c';

// Two refreshes, as the writer makes them: `later` ms after `first`.
function twoWrites(first, second, later) {
  const t0 = Date.now() - 60000;
  const once = usageState.nextDecks(null, Object.assign({ dir: FOLDER, ctx: 10 }, first), t0);
  return usageState.nextDecks(once, Object.assign({ dir: FOLDER, ctx: 20 }, second), t0 + later);
}

test('two sessions in one folder both stay', function () {
  const decks = twoWrites({ sessionId: A, tokens: 100000 }, { sessionId: B, tokens: 300000 }, 1000);
  assert.deepStrictEqual(Object.keys(decks).sort(), [A, B]);
  assert.strictEqual(decks[A].tokens, 100000, 'the first writer keeps its own figure');
  assert.strictEqual(decks[A].dir, FOLDER, 'and the folder it was taken in');
});

test('a reading with no session id writes no entry', function () {
  assert.deepStrictEqual(usageState.nextDecks(null, { dir: FOLDER, ctx: 5 }, Date.now()), {});
});

test('the status line keeps two sessions in one folder', function () {
  const first = statusline.buildState(null, 10, NO_LIMITS, A, FOLDER, { tokens: 100000, window: 1000000 });
  const second = statusline.buildState(first, 30, NO_LIMITS, B, FOLDER, { tokens: 300000, window: 1000000 });
  assert.deepStrictEqual(Object.keys(second.decks).sort(), [A, B]);
});

test('a tab shows its owner, not the newer sibling', function () {
  const decks = twoWrites({ sessionId: A, tokens: 100000 }, { sessionId: B, tokens: 300000 }, 1000);
  const entry = usageState.entryFor(decks, { dir: FOLDER, owners: [A], owned: [A, B] }, Date.now());
  assert.strictEqual(entry && entry.tokens, 100000);
  const theirs = usageState.entryFor(decks, { dir: FOLDER, owners: [B], owned: [A, B] }, Date.now());
  assert.strictEqual(theirs && theirs.tokens, 300000, 'and the sibling its own');
});

test('after /clear the new session replaces the old', function () {
  const decks = twoWrites({ sessionId: A, tokens: 250000 }, { sessionId: C, tokens: 20000 }, 1000);
  const entry = usageState.entryFor(decks, { dir: FOLDER, owners: [A], owned: [A] }, Date.now());
  assert.strictEqual(entry && entry.tokens, 20000, 'the newer unowned entry is the tab\'s');
  const older = twoWrites({ sessionId: C, tokens: 20000 }, { sessionId: A, tokens: 250000 }, 1000);
  assert.strictEqual(usageState.entryFor(older, { dir: FOLDER, owners: [A], owned: [A] }, Date.now()).tokens, 250000,
    'an older unowned entry does not');
  assert.strictEqual(usageState.entryFor(decks, { dir: path.join(FOLDER, 'other'), owners: [A], owned: [A] }, Date.now()),
    null, 'another folder has no reading');
});

test('an old-shape file reads as no figure', function () {
  const now = Date.now();
  const at = new Date(now - 1000).toISOString();
  const old = { [FOLDER]: { ctx: 40, tokens: 400000, at, session_id: A } };
  assert.strictEqual(usageState.entryFor(old, { dir: FOLDER, owners: [A], owned: [A] }, now), null,
    'a folder-keyed entry without dir is no figure');
  const next = usageState.nextDecks(old, { sessionId: B, dir: FOLDER, ctx: 3 }, now);
  assert.deepStrictEqual(next[FOLDER], old[FOLDER], 'the old writer\'s entry is kept as it was');
  assert.strictEqual(usageState.entryFor(next, { dir: FOLDER, owners: [A], owned: [A, B] }, now), null,
    'and still read as no figure beside a new one');
  const stale = { [A]: { dir: FOLDER, ctx: 1, at: new Date(now - usageState.ENTRY_WINDOW_MS - 1).toISOString() } };
  assert.deepStrictEqual(usageState.nextDecks(stale, {}, now), {}, 'past the window an entry is dropped');
});

function runStatusline(env, payload) {
  return new Promise(function (resolve, reject) {
    const child = spawn(process.execPath, [STATUSLINE], {
      env: Object.assign({}, process.env, env),
      stdio: ['pipe', 'ignore', 'ignore'],
    });
    child.on('error', reject);
    child.on('close', resolve);
    child.stdin.end(JSON.stringify(payload));
  });
}

test('the alert and the deck agree on the file', async function (t) {
  const dir = aScratchDir(t);
  const file = path.join(dir, 'elsewhere', 'usage.json');
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const resetsAt = epoch(Date.now() + 2 * HOUR);

  await runStatusline(
    { HOME: home, USERPROFILE: home, PILOT_DECK_DIR: path.join(home, 'pilot'), PILOT_USAGE_FILE: file },
    { session_id: 's', rate_limits: { five_hour: { used_percentage: 61, resets_at: resetsAt } } }
  );

  assert.ok(fs.existsSync(file), 'the writer wrote where PILOT_USAGE_FILE says');
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'context-usage-state.json')), 'and not under the home');

  const previous = process.env.PILOT_USAGE_FILE;
  process.env.PILOT_USAGE_FILE = file;
  t.after(() => {
    if (previous === undefined) delete process.env.PILOT_USAGE_FILE;
    else process.env.PILOT_USAGE_FILE = previous;
  });
  const { readUsage } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'deck', 'usage.mjs')).href);
  assert.strictEqual(readUsage().line.find((segment) => segment.key === 'ses').pct, '61%', 'the deck read what the writer wrote');
});
