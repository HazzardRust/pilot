/**
 * The parsed store the readers share (deck-ui-keyboard-speed spec 4, A3, L5, ADR 0236). Parsing
 * `deck.json` is most of the daemon's CPU, and one view read it six times while every parked wait read it
 * again on each change. `deckSnapshot()` parses once per change of the file, keyed on its stat, and hands
 * every reader the same deep-frozen deck, so a reader that tries to change it throws instead of changing
 * what the next reader sees.
 *
 * The key is the file's path, size, mtime and inode, and the machine file's beside it, since both decode
 * the deck: a write from any process replaces the file by rename and changes the key, so no in-process
 * hint and no time-based expiry is needed. Writers never read this: they mutate what they read, and keep
 * a fresh `readDeck()` (L5).
 */

import fs from 'node:fs';
import path from 'node:path';

import { readDeck, storeFile } from './store-core.mjs';

let parses = 0;
let held = { key: null, deck: null };

/** A file's identity as the key spells it; an absent file is a key too, so an empty deck is held. */
function statKey(file) {
  try {
    const stat = fs.statSync(file, { bigint: true });
    return `${stat.size}:${stat.mtimeNs}:${stat.ino}`;
  } catch (err) {
    if (err.code === 'ENOENT') return 'absent';
    throw err;
  }
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const inner of Object.values(value)) deepFreeze(inner);
  return Object.freeze(value);
}

/** The store's identity now, stat-only: `deck.json`'s path and stat key, and `machine.json`'s beside it. */
export function storeKey() {
  const file = storeFile();
  return `${file}|${statKey(file)}|${statKey(path.join(path.dirname(file), 'machine.json'))}`;
}

/** The store as `readDeck()` returns it, deep-frozen, parsed again only when `deck.json` or `machine.json` changes. */
export function deckSnapshot() {
  // Taken before the read, so the deck held is never older than its key: a write landing between the
  // two is parsed again on the next call, never missed.
  const key = storeKey();
  if (held.key !== key) {
    const deck = deepFreeze(readDeck());
    parses += 1;
    held = { key, deck };
  }
  return held.deck;
}

/** How many times `deckSnapshot` has parsed the store, for the tests that pin one parse per change. */
export function snapshotParses() {
  return parses;
}
