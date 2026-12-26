#!/usr/bin/env node
/**
 * StatusLine command. The status line is the only Claude Code surface that
 * receives live usage figures on stdin — no hook event payload carries them —
 * so this prints them as one line, `lib/usage-line.js`'s segments in colour, and
 * drops a snapshot in a file for the alert hook, the guard and the deck.
 *
 *   context_window          the session's own; shown against the hand-off mark
 *   rate_limits.five_hour   the session limit, displayed and alerted on
 *   rate_limits.seven_day   the weekly limit, displayed and alerted on
 *
 * Payload shape, per the Claude Code binary:
 *   rate_limits: { five_hour|seven_day: { used_percentage, resets_at } }
 * where resets_at is unix epoch SECONDS. The block is missing entirely on some
 * auth modes and before the first API response, so a missing limit means
 * "unknown" and the previous reading is kept rather than overwritten with zero.
 *
 * This file has to keep working as a bare "node <path>" with no package around
 * it, because that is how statusLine in settings.json launches it. So it stays
 * dependency-free CommonJS.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { atomicWriteFileSync } = require('./lib/atomic-write.js');
// The hooks' one spelling of "the same directory".
const { repoKey } = require('./lib/deck.js');
const { lastAssistantUsage } = require('./lib/transcript-tail.js');
const { windowFor } = require('./lib/model-windows.js');

const { usageLine, lineText } = require('./lib/usage-line.js');
const { statePath, readState, mergeLimit, nextDecks } = require('./lib/usage-state.js');

function computePercentage(data) {
  const cw = data && data.context_window;
  if (!cw) return null;
  if (typeof cw.used_percentage === 'number') return cw.used_percentage;
  if (
    typeof cw.total_input_tokens === 'number' &&
    typeof cw.context_window_size === 'number' &&
    cw.context_window_size > 0
  ) {
    return (cw.total_input_tokens / cw.context_window_size) * 100;
  }
  return null;
}

// The context in use, as a count: `{ tokens, window }`, either one null when the
// payload does not say. Captured from Claude Code 2.1.337 on 2026-12-06: its
// `used_percentage` (13 for 53,603 tokens) is taken against about 400,000 tokens
// while `context_window_size` says 1,000,000, so no window turns the percentage
// back into tokens. The count is `current_usage`, the last request's input, summed
// the way `lib/transcript-tail.js` sums a transcript's; `total_input_tokens` is
// not used, because it is documented as the session's cumulative input and would
// only equal the context on a session's first request.
function contextTokens(data) {
  const cw = data && data.context_window;
  const usage = cw && cw.current_usage;
  const count = function (n) { return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null; };
  let tokens = null;
  if (usage && typeof usage === 'object') {
    const parts = [usage.input_tokens, usage.cache_creation_input_tokens, usage.cache_read_input_tokens].map(count);
    if (parts.some(function (n) { return n !== null; })) {
      tokens = parts.reduce(function (sum, n) { return sum + (n || 0); }, 0);
    }
  }
  const size = cw && count(cw.context_window_size);
  return { tokens: tokens, window: size ? size : null };
}

// The count the line shows: `current_usage`'s, else the last assistant usage in
// the payload's own transcript (sized by its model, as the guard's fallback
// sizes it), else null, which the line draws as unknown. Display only (A5):
// `main()` still writes `contextTokens`' count to the deck entry, never this fallback.
function shownCount(data) {
  const sent = contextTokens(data);
  if (typeof sent.tokens === 'number') return sent;
  const usage = lastAssistantUsage(data && data.transcript_path);
  if (!usage || !Number.isFinite(usage.tokens)) return null;
  return { tokens: usage.tokens, window: windowFor(usage.model) };
}

function readLimit(block) {
  if (!block || typeof block.used_percentage !== 'number') return null;
  return {
    pct: block.used_percentage,
    resetsAt: typeof block.resets_at === 'number' ? block.resets_at : null,
  };
}

function readLimits(data) {
  const rl = (data && data.rate_limits) || {};
  return { session: readLimit(rl.five_hour), weekly: readLimit(rl.seven_day) };
}

// A plain snapshot — no history, no thresholds. The alert hook derives
// everything it needs from this, so there is no shared state to keep in sync.
//
// `session_id` is the writer, not a reading: every session on this machine
// writes this one file, and several of them run at once. The context-size guard
// reads `ctx` back as the main session's own reading, so without a name beside
// it that figure can be another instance's. Never inherited from the previous
// snapshot — a refresh that carried no id is an unidentified writer, and saying
// so is what lets a reader refuse it.
//
// `decks` is added beside those four and never instead of them: the guard reads
// the top level and belongs to another slice, so an older reader of this file
// goes on reading exactly what it always read (L31).
//
// The `decks` map holds every session's last reading under its own session id,
// with the folder it was taken in (L1): two sessions in one folder are two
// entries, and the deck, the guard and the chain pick one by its run
// (`entryFor`). `tokens` and `window` are the count `contextTokens` read, on
// the entry only when the payload carried them; `ctx` stays for the display.
function buildState(prev, ctx, limits, sessionId, dir, count) {
  const old = (prev && typeof prev === 'object') ? prev : {};
  const now = Date.now();
  const reading = {
    sessionId,
    dir: typeof dir === 'string' && dir.trim() !== '' ? repoKey(dir) : null,
    ctx,
    tokens: count && typeof count.tokens === 'number' ? count.tokens : undefined,
    window: count && typeof count.window === 'number' ? count.window : undefined,
  };
  return {
    ctx: typeof ctx === 'number' ? ctx : (old.ctx ?? null),
    session: mergeLimit(old.session, limits.session, now),
    weekly: mergeLimit(old.weekly, limits.weekly, now),
    session_id: typeof sessionId === 'string' && sessionId !== '' ? sessionId : null,
    decks: nextDecks(old.decks, reading, now),
  };
}

// Write-then-rename: the alert hook reads this after every tool call and would
// otherwise be able to catch a half-written file.
function writeState(state) {
  try {
    fs.mkdirSync(path.dirname(statePath()), { recursive: true });
    atomicWriteFileSync(statePath(), JSON.stringify(state));
  } catch (err) {
    // Best effort. A failed write just means no alert until the next refresh.
  }
}

const GREY = '90';
const BAND_COLOURS = {
  fine: '1;32', // green
  warm: '1;33', // yellow
  high: '1;31', // red
  critical: '1;41', // red background
};

// The \x1b is load-bearing: without the ESC byte these are not escape sequences
// at all, and the line renders as "[90mses [0m[1;31m92%[0m".
function paint(code, text) {
  return text === '' ? '' : '\x1b[' + code + 'm' + text + '\x1b[0m';
}

// The launch directory, workspace.project_dir, which is the one the deck client
// registers (L13): a session that cd's keeps sending it beside a current_dir that
// has moved on. Else current_dir, else this process's cwd.
function workspaceDir(data) {
  const ws = data && data.workspace;
  return (ws && ws.project_dir) || (ws && ws.current_dir) || process.cwd();
}

// `lineText`'s characters in colour: each percentage bold in its band, the rest grey.
function buildLine(segments) {
  const text = lineText(segments);
  let line = '';
  let drawn = 0;
  for (const { key, pct, band } of segments) {
    if (pct === null) continue;
    const at = text.indexOf(key + ' ' + pct, drawn) + key.length + 1;
    line += paint(GREY, text.slice(drawn, at)) + paint(BAND_COLOURS[band], pct);
    drawn = at + pct.length;
  }
  return line + paint(GREY, text.slice(drawn));
}

function main() {
  let raw = '';
  let emitted = false;
  process.stdin.setEncoding('utf8');
  // Without these listeners a broken pipe is rethrown and the status line
  // silently stops rendering.
  process.stdout.on('error', function () { /* harness stopped reading */ });
  process.stdin.on('error', function () { finish(); });
  process.stdin.on('data', function (c) { raw += c; });
  process.stdin.on('end', finish);

  function finish() {
    if (emitted) return;
    emitted = true;

    // The leading byte-order mark is stripped because Windows PowerShell puts
    // one in front of anything it pipes to a native process and JSON.parse
    // throws on it. The harness writes the payload itself and never adds one,
    // but a render by hand goes through a shell, and losing every reading to an
    // invisible character looks exactly like a status line that does not work.
    let data = {};
    try { data = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (err) { data = {}; }

    let ctx = null;
    let limits = { session: null, weekly: null };
    let count = null;
    try {
      ctx = computePercentage(data);
      limits = readLimits(data);
      count = contextTokens(data);
    } catch (err) { /* leave all three unknown */ }

    // The limits are the account's, so the line shows the file's merged ones, as the
    // deck does: another session's refresh may know them when this payload does not.
    let account = limits;
    try {
      const state = buildState(readState(), ctx, limits, data && data.session_id, workspaceDir(data), count);
      account = state;
      writeState(state);
    } catch (err) {
      // Never let state bookkeeping break the status line itself.
    }

    let shown = null;
    try { shown = shownCount(data); } catch (err) { /* no count to show */ }

    let line = '';
    try {
      line = buildLine(usageLine({ ctx: shown, session: account.session, weekly: account.weekly }, Date.now()));
    } catch (err) { /* nothing to print */ }
    try { process.stdout.write(line); } catch (err) { /* EPIPE */ }
  }
}

module.exports = { computePercentage, readLimits, buildState, buildLine, shownCount };

if (require.main === module) main();
