/**
 * The one idle rule of a repository's listener (idle-listen spec 1, 3; L2, L3): whether its pilot is idle and, if so,
 * when it lets go. The daemon serves it on `GET /api/record` as `idle`, and every client (the wait, the Stop gate,
 * `pilot handoff`, the look) reads that spelling rather than computing its own. Not `deck/idle.mjs`, which is the
 * deck's own exit (ADR 0136).
 *
 * The idle clock is repository activity, not turns (L3): a wait's exit ends a turn every 50 minutes, so a turn clock
 * would never reach the hour.
 */

import { messagesOf, sameRepo } from './items.mjs';

/** The idle limit (§4): the one-hour prompt cache, past which a context is read uncached anyway. In minutes. */
export const IDLE_LIMIT_MINUTES = 60;

/** The longest limit honoured, a year: past it `since + limit` can leave the Date range and the record would throw. */
const MAX_IDLE_MINUTES = 365 * 24 * 60;

/** `PILOT_IDLE_MINUTES` from the daemon's environment as a limit in minutes: a positive integer up to a year, anything else 60. */
export function idleLimitMinutesOf(env = process.env) {
  const text = env?.PILOT_IDLE_MINUTES;
  const minutes = typeof text === 'string' && /^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN;
  return Number.isSafeInteger(minutes) && minutes > 0 && minutes <= MAX_IDLE_MINUTES ? minutes : IDLE_LIMIT_MINUTES;
}

/** The newest readable moment of activity on one item: its posting, any message, its resolve. */
function newestOf(item) {
  const stamps = [item?.postedAt, item?.resolvedAt, ...messagesOf(item).map((message) => message?.repliedAt)];
  return Math.max(-Infinity, ...stamps.map((stamp) => (typeof stamp === 'string' ? Date.parse(stamp) : NaN)).filter(Number.isFinite));
}

/**
 * `repo`'s listener state, pure. `live` is the caller's: a live main-lane ticket or a live co-pilot (`lanesOf`,
 * `isLiveCoPilot`), and `idle` is its negation. `since` is the newest `postedAt`, `repliedAt` or `resolvedAt` over
 * `repo`'s items, or null with none readable; `letGoAt` is `since + limitMs` while idle, and null while live or with no
 * `since`. `now` is the moment asked at, accepted so every caller asks the same question.
 */
export function listenIdleOf(items, repo, now, { limitMs, live }) {
  // A fold, not a spread: a store's items are not bounded by an argument list's length.
  const newest = (Array.isArray(items) ? items : []).reduce((at, item) => (sameRepo(item?.repo, repo) ? Math.max(at, newestOf(item)) : at), -Infinity);
  const since = Number.isFinite(newest) ? new Date(newest).toISOString() : null;
  const idle = live !== true;
  const letGoAt = idle && since !== null ? new Date(newest + limitMs).toISOString() : null;
  return { idle, since, letGoAt, limitMinutes: limitMs / 60_000 };
}
