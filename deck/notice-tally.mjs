/**
 * Which change notices the deck sends, by source (press-read-once spec 5, S2). Every `announceChange` names
 * its caller, and each notice is counted here: `sent`, and `unwritten` when the store's stat key has not moved
 * since the notice before it, a notice that told the pages of no write. In memory, since the daemon's life,
 * and only source names and counts: no item text and no ids. `GET /api/health` carries it.
 */

import { storeKey } from './store-snapshot.mjs';

const tally = new Map();
let lastKey = null;

/** One notice from `source`: counted, and counted unwritten when the store is unchanged since the last notice. */
export function noteNotice(source) {
  let key = null;
  try {
    key = storeKey();
  } catch (err) {
    console.error('[deck] the notice tally could not stat the store:', err.message);
  }
  const counts = tally.get(source) ?? { sent: 0, unwritten: 0 };
  counts.sent += 1;
  if (key !== null && key === lastKey) counts.unwritten += 1;
  tally.set(source, counts);
  lastKey = key;
}

/** Each source's counts so far, as a plain object for the health answer. */
export function noticeTally() {
  return Object.fromEntries([...tally].map(([source, { sent, unwritten }]) => [source, { sent, unwritten }]));
}
