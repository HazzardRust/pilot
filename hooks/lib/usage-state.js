/**
 * The one place that knows where the usage snapshot lives and when a limit in it
 * has stopped being true. The status line writes the file, the alert hook and the
 * deck read it; each used to carry its own copy of the path and none dropped a
 * limit whose window had ended, so a 5-hour figure outlived its reset.
 *
 * Dependency-free CommonJS: the hooks launch as a bare `node <path>`, and the
 * deck (ESM) imports this file rather than re-declaring the rules.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { pathKey } = require('./platform.js');

// How long a directory's reading stays in the snapshot's `decks` map (A11).
const ENTRY_WINDOW_MS = 12 * 60 * 60 * 1000;

// PILOT_USAGE_FILE moves the file for the suite and for a scratch run; resolved
// per call so setting it after load still takes effect.
function statePath() {
  return process.env.PILOT_USAGE_FILE || path.join(os.homedir(), '.claude', 'context-usage-state.json');
}

// The parsed snapshot, or null for a file that is absent, empty or half written.
function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file || statePath(), 'utf8'));
  } catch (err) {
    return null;
  }
}

// A limit is live until its reset time (epoch seconds) passes (L5). One with no
// reset time cannot be shown to have ended, so it stays (L6).
function liveLimit(limit, nowMs) {
  if (!limit || typeof limit !== 'object') return null;
  if (typeof limit.resetsAt === 'number' && limit.resetsAt * 1000 <= nowMs) return null;
  return limit;
}

// What to store for a limit: the later window wins; inside one window the higher
// reading wins, because usage only rises until the reset. A stored limit past its
// reset is dropped, so a payload with no limit of its own writes null.
function mergeLimit(stored, fresh, nowMs) {
  const old = liveLimit(stored, nowMs);
  const now = liveLimit(fresh, nowMs);
  if (!old) return now;
  if (!now) return old;
  if (typeof old.resetsAt === 'number' && typeof now.resetsAt === 'number') {
    if (now.resetsAt > old.resetsAt) return now;
    if (now.resetsAt < old.resetsAt) return old;
  }
  return now.pct >= old.pct ? now : old;
}

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// A session id as the payload carries one; anything else (`__proto__` included)
// is never made a key of the map.
const SESSION_ID = /^[A-Za-z0-9_-]{1,200}$/;

// The `decks` map after one status-line refresh (L1): every entry still inside
// ENTRY_WINDOW_MS kept whatever its key, so an older writer's folder-keyed entry
// survives a newer writer and the reverse (A4), and this session's reading put
// under its own id with the folder it was taken in. Two sessions in one folder
// are two entries. No id, no folder or no figure writes nothing.
function nextDecks(prev, reading, nowMs) {
  const was = isEntry(prev) ? prev : {};
  const kept = {};
  Object.keys(was).forEach(function (key) {
    const at = isEntry(was[key]) ? Date.parse(was[key].at) : NaN;
    if (Number.isFinite(at) && nowMs - at <= ENTRY_WINDOW_MS) kept[key] = was[key];
  });
  const { sessionId, dir, ctx, tokens, window } = reading || {};
  const hasCount = typeof tokens === 'number';
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return kept;
  if (typeof dir !== 'string' || dir.trim() === '' || (typeof ctx !== 'number' && !hasCount)) return kept;
  const entry = { dir, ctx: typeof ctx === 'number' ? ctx : null, at: new Date(nowMs).toISOString() };
  if (hasCount) entry.tokens = tokens;
  if (typeof window === 'number') entry.window = window;
  kept[sessionId] = entry;
  return kept;
}

// The entry a run's tab, the guard and the chain read for `dir` (L1, A3): the
// newest inside the window whose session is one of `owners`, or is no stored
// run's at all (a session after `/clear`). A sibling run's entry is never it,
// however recent. An entry with no `dir` is the old folder-keyed shape and is
// never read (A4).
function entryFor(decks, q, nowMs) {
  if (!isEntry(decks) || !q || typeof q.dir !== 'string' || q.dir.trim() === '') return null;
  const want = pathKey(q.dir);
  const owners = new Set(q.owners || []);
  const owned = new Set(q.owned || []);
  let best = null;
  let bestAt = -Infinity;
  Object.keys(decks).forEach(function (id) {
    const entry = decks[id];
    if (!isEntry(entry) || typeof entry.dir !== 'string' || pathKey(entry.dir) !== want) return;
    if (owned.has(id) && !owners.has(id)) return;
    const at = Date.parse(entry.at);
    if (!Number.isFinite(at) || nowMs - at > ENTRY_WINDOW_MS || at <= bestAt) return;
    best = entry;
    bestAt = at;
  });
  return best;
}

module.exports = { statePath, readState, ENTRY_WINDOW_MS, liveLimit, mergeLimit, nextDecks, entryFor };
