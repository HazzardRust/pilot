/**
 * Where a walkthrough's screenshots stand (walkthrough-pictures S1), read off the item alone. Its own small module, since
 * the page's renderer and Rune's view both load it and neither needs what `picture-run.mjs` starts.
 */

import { KIND_WALKTHROUGH, SIGN_OFF, chosenOf, isOpen } from './items.mjs';

/** How long either agent has from the press (A7). */
export const PICTURES_MS = 10 * 60_000;

/** An open walkthrough the user has not signed: the only thread with the button. Its Sign off is the page's own button, never among its stored options. */
export const takesPictures = (item) => item?.kind === KIND_WALKTHROUGH && isOpen(item) && chosenOf({ options: [SIGN_OFF], replies: item.replies }) !== SIGN_OFF;

/** Whether the press stored on `item` is still inside its time. One dated ahead, by a clock set back since, holds no longer. */
const isInTime = (startedAt, now) => Math.abs(now - Date.parse(startedAt)) < PICTURES_MS;

/** The button's state, or null for no button. `unfinished`: a press whose time passed with nobody left to say so (E8). */
export function picturesOf(item, now = Date.now()) {
  if (!takesPictures(item)) return null;
  const since = item.pictures?.startedAt;
  if (since === undefined) return { state: 'ready' };
  return isInTime(since, now) ? { state: 'taking', since } : { state: 'unfinished', since };
}
