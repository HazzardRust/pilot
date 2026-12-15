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

module.exports = { statePath, readState, ENTRY_WINDOW_MS, liveLimit, mergeLimit };
