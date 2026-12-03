/**
 * The one idle rule of a repository's listener (idle-listen spec 1, 3; L2, L3): whether its pilot is idle and, if so,
 * when it lets go. The daemon serves it on `GET /api/record` as `idle`, and every client (the wait, the Stop gate,
 * `pilot handoff`, the look) reads that spelling rather than computing its own. Not `deck/idle.mjs`, which is the
 * deck's own exit (ADR 0136).
 *
 * The idle clock is repository activity, not turns (L3): a wait's exit ends a turn every 50 minutes, so a turn clock
 * would never reach the hour. A session's start in the repository is activity too (ADR 0240, amending L3).
 */

import { holdsWait } from './agents.mjs';
import { KIND_HANDOFF, isOpen, liveTicketOf, messagesOf, sameRepo } from './items.mjs';
import { listStoredRuns, ownerFilter, repliesSince } from './store-runs.mjs';

/** The idle limit (§4): the one-hour prompt cache, past which a context is read uncached anyway. In minutes. */
const IDLE_LIMIT_MINUTES = 60;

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

/** The newest readable `startedAt` over `repo`'s runs (idle-session-start, ADR 0240); none, or not an array, is -Infinity. */
function newestStartOf(runs, repo) {
  if (!Array.isArray(runs)) return -Infinity;
  return runs.reduce((at, run) => (sameRepo(run?.repo, repo) && typeof run.startedAt === 'string' ? Math.max(at, Date.parse(run.startedAt) || -Infinity) : at), -Infinity);
}

/**
 * `repo`'s listener state, pure. `live` is the caller's: a live main-lane ticket or a live co-pilot (`lanesOf`,
 * `isLiveCoPilot`), and `idle` is its negation. `since` is the newest `postedAt`, `repliedAt` or `resolvedAt` over
 * `repo`'s items and `startedAt` over `repo`'s `runs` (a session's start is activity, ADR 0240), or null with none
 * readable; `letGoAt` is `since + limitMs` while idle, and null while live or with no `since`.
 *
 * `wakes` (idle-listen spec 5, 6) are the item ids of the replies a let-go session is woken by: of the caller's
 * pilot-owned `replies`, those on `repo` still untaken and written after its newest open hand-off, the idle one the
 * session let go at. None while live, so a live context, whose own wait takes its replies, starts no second one.
 */
export function listenIdleOf(items, repo, { limitMs, live, wakes: replies, runs }) {
  const mine = (Array.isArray(items) ? items : []).filter((item) => sameRepo(item?.repo, repo));
  // A fold, not a spread: a store's items are not bounded by an argument list's length.
  const newest = mine.reduce((at, item) => Math.max(at, newestOf(item)), newestStartOf(runs, repo));
  const since = Number.isFinite(newest) ? new Date(newest).toISOString() : null;
  const idle = live !== true;
  const letGoAt = idle && since !== null ? new Date(newest + limitMs).toISOString() : null;
  return { idle, since, letGoAt, limitMinutes: limitMs / 60_000, wakes: idle ? wakesOf(mine, repo, replies) : [] };
}

/** The ids, once each, of `replies` untaken on `repo` since its newest open hand-off was posted. */
function wakesOf(mine, repo, replies) {
  const handoff = mine.filter((item) => item?.kind === KIND_HANDOFF && isOpen(item)).reduce((at, item) => Math.max(at, Date.parse(item.postedAt) || -Infinity), -Infinity);
  if (!Number.isFinite(handoff) || !Array.isArray(replies)) return [];
  // Untaken as `deck_wait --untaken` reads it: never handed over, on an open thread or a taken default.
  const waking = (reply) => sameRepo(reply?.repo, repo) && !reply.deliveredAt && (reply.open === true || reply.default === true) && Date.parse(reply.repliedAt) > handoff;
  return [...new Set(replies.filter(waking).map((reply) => reply.itemId))].filter((id) => typeof id === 'string');
}

/**
 * `repo`'s `idle` and `listening` as `/api/record` serves them. Live is a live main-lane ticket or `coPilot` live;
 * `idle` carries the daemon's limit and, only while idle, the replies on `repo` the pilot's wait would hear, so a live
 * record reads no reply. `listening` is a parked **pilot** wait (spec 2): another kind's wait hears none of its replies.
 * The runs come from `deck`, the record answer's one read (deck-store-speed L2), or from a fresh read without one;
 * the wakes always from the shared snapshot `repliesSince` reads, which is that same deck on the record route.
 */
export function idleRecordOf(items, repo, coPilot, deck) {
  const live = liveTicketOf(items, repo) !== undefined || coPilot?.live === true;
  const wakes = live ? [] : repliesSince(0, Infinity).replies.filter((reply) => sameRepo(reply?.repo, repo)).filter(ownerFilter('pilot'));
  return {
    idle: listenIdleOf(items, repo, { limitMs: idleLimitMinutesOf() * 60_000, live, wakes, runs: listStoredRuns(deck) }),
    listening: typeof repo === 'string' && holdsWait(repo, 'pilot'),
  };
}
