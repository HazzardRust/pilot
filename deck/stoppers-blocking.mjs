/**
 * `pilot stoppers --blocking` (stoppers-recount S3, spec 3, L4): every answered blocking question re-read as if it had
 * been posted plain, under the deck's own `defaultable` and `DEFAULT_MS`, so blocking-bar §9 item 5 can measure what
 * the default would have saved. Pure: it asks the deck's predicate, never a copy of it, and returns numbers only.
 */

import { isBlockedTitle } from './blocked-shape.mjs';
import { DEFAULT_MS, defaultable } from './store-defaults.mjs';

const MIN = 60_000;

/** The six replay counts, waits in minutes (unrounded; the printer rounds). */
const emptyReplay = () => ({ posted: 0, answered: 0, waited: 0, dueUnflagged: 0, matchRec: 0, savedMin: 0 });

/** `item` as it would read posted plain and still open: no blocking flag, no messages, no close. */
const unflagged = (item) => ({ ...item, blocking: false, replies: [], resolvedAt: undefined, resolution: undefined });

/**
 * The replay over `items` in `window` (L4): posted is a blocking question with `postedAt` in the window; answered,
 * its first user reply at or before `to`; due, answered after at least `DEFAULT_MS` and `defaultable` once unflagged;
 * matching, due and answered with the `recommended` text; saved, the wait past `DEFAULT_MS` of each matching one.
 */
export function blockingReplay(items, window) {
  const replay = { Blocked: emptyReplay(), decision: emptyReplay() };
  for (const item of items) {
    if (item?.kind !== 'question' || item.blocking !== true) continue;
    const posted = Date.parse(item.postedAt);
    if (!(posted >= window.from && posted <= window.to)) continue;
    const row = replay[isBlockedTitle(item.title) ? 'Blocked' : 'decision'];
    row.posted += 1;
    const reply = (Array.isArray(item.replies) ? item.replies : []).find((message) => message?.from === 'user');
    const repliedAt = Date.parse(reply?.repliedAt);
    if (!Number.isFinite(repliedAt) || repliedAt > window.to) continue;
    const wait = repliedAt - posted;
    row.answered += 1;
    row.waited += wait / MIN;
    if (wait < DEFAULT_MS || !defaultable(unflagged(item))) continue;
    row.dueUnflagged += 1;
    if (reply.text !== item.recommended) continue;
    row.matchRec += 1;
    row.savedMin += (wait - DEFAULT_MS) / MIN;
  }
  return replay;
}

/** The two printed lines, `Blocked posted 64 answered 41 waited 10891 …` then `decision …`, minutes rounded. */
export const replayLines = (replay) => ['Blocked', 'decision'].map((name) => {
  const row = replay[name];
  return `${name} ${Object.keys(row).map((key) => `${key} ${Math.round(row[key])}`).join(' ')}`;
});
