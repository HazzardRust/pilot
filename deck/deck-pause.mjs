/**
 * The deck's pause (deck-message-events spec 7; L9, A8, A12): the user's stored "stop pushing the pilot to take work",
 * one for every repository, `deck.pause: { at, by }` in `deck.json`. `lanesOf` reads it, so no lane is refused while it is
 * set; it is no stash, which is one ticket's, and it holds no timer (A10).
 */

import { readDeck, writeDeck } from './store-core.mjs';

const SETTERS = new Set(['user', 'pilot']);

/** `deck`'s pause as `{ at, by }`, or null for none; an absent or malformed one, a store written before it included, is none. */
export function pauseOf(deck) {
  const { at, by } = deck?.pause ?? {};
  return typeof at === 'string' && Number.isFinite(Date.parse(at)) && SETTERS.has(by) ? { at, by } : null;
}

/** Pauses or resumes the deck and returns the pause as it now stands. On while on keeps the first, its `at` and its `by`. */
export function setPause(on, by) {
  const deck = readDeck();
  const paused = pauseOf(deck);
  if (on === (paused !== null)) return paused;
  if (on) deck.pause = { at: new Date().toISOString(), by };
  else delete deck.pause;
  writeDeck(deck);
  return pauseOf(deck);
}
