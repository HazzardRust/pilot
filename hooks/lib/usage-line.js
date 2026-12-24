/**
 * The usage line, `ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h`: its figures,
 * bands and words, decided here once. The command line, the web deck and Rune only
 * draw the segments (ADR NNNN).
 *
 * Dependency-free CommonJS: the hooks launch as a bare `node <path>`.
 *
 * type Segment = { key: 'ctx'|'ses'|'wk', pct: string|null,
 *   band: 'fine'|'warm'|'high'|'critical'|null, detail: string|null, until: number|null }
 */

'use strict';

const { marksFor } = require('../context-size-guard.js');
const { bandFor, tokens: tokensText } = require('./guard-status.js');
const { ENTRY_WINDOW_MS, liveLimit } = require('./usage-state.js');

const MINUTE_MS = 60 * 1000;

const unknown = (key) => ({ key, pct: null, band: null, detail: null, until: null });

/** Two units, cut down: `2d 19h`, `4h 13m`, then `13m`, then `<1m`. */
function timeLeft(ms) {
  const minutes = Math.floor(ms / MINUTE_MS);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  return minutes > 0 ? `${minutes}m` : '<1m';
}

/**
 * The context against the hand-off mark of its window, rounded down so 100% never
 * shows early. A count of 0 is no reading: every request has some input.
 */
function ctxSegment(ctx, nowMs) {
  if (!ctx || !Number.isFinite(ctx.tokens) || ctx.tokens <= 0) return unknown('ctx');
  const until = Number.isFinite(ctx.at) ? ctx.at + ENTRY_WINDOW_MS : null;
  if (until !== null && nowMs > until) return unknown('ctx');
  const band = bandFor(ctx.tokens, ctx.window);
  return {
    key: 'ctx',
    pct: Math.floor((ctx.tokens * 100) / marksFor(ctx.window).hard) + '%',
    // The guard's top band is the plain red of `high`; the red-backed `critical` is the plan limits' own.
    band: band === 'critical' ? 'high' : band,
    detail: tokensText(ctx.tokens) + ' tok',
    until,
  };
}

function limitBand(pct) {
  if (pct >= 95) return 'critical';
  if (pct >= 90) return 'high';
  return pct >= 80 ? 'warm' : 'fine';
}

function limitSegment(key, limit, nowMs) {
  const live = liveLimit(limit, nowMs);
  if (!live || !Number.isFinite(live.pct)) return unknown(key);
  const until = Number.isFinite(live.resetsAt) ? live.resetsAt * 1000 : null;
  return {
    key,
    pct: live.pct.toFixed(0) + '%',
    band: limitBand(live.pct),
    detail: until === null ? null : timeLeft(until - nowMs),
    until,
  };
}

/**
 * The segments of one reading. `ctx` absent is a reading of no session, and gets no
 * segment; `ctx` null is a session with no figure yet, and reads `unknown`.
 */
function usageLine(reading, nowMs) {
  const limits = [limitSegment('ses', reading.session, nowMs), limitSegment('wk', reading.weekly, nowMs)];
  return reading.ctx === undefined ? limits : [ctxSegment(reading.ctx, nowMs), ...limits];
}

function lineText(segments) {
  return segments
    .map((s) => [s.key, s.pct ?? 'unknown', s.detail].filter((word) => word !== null).join(' '))
    .join(' - ');
}

module.exports = { usageLine, lineText };
