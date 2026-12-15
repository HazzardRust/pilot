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
  assert.strictEqual(readUsage().session.pct, 61, 'the deck read what the writer wrote');
});
