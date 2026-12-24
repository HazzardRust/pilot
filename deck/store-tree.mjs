/**
 * The one tree this process holds of the store (deck-in-memory L1, L3; deck-ui-keyboard-speed A3): deep-frozen, so
 * every reader shares it, replaced by each save, and parsed again only when another process or a hand changed the
 * files. The key is `deck.json`'s path, size, mtime and inode and `machine.json`'s, since both decode the deck, so
 * no in-process hint and no time-based expiry is needed. `store-core.mjs` parses and saves; this only holds.
 */

import fs from 'node:fs';
import path from 'node:path';

import { draftOf, settle } from './deck-draft.mjs';

let parses = 0;
let held = { key: null, tree: null };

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

/** The identity now, stat-only, of the store at `file`. */
export const keyOf = (file) => `${file}|${statKey(file)}|${statKey(path.join(path.dirname(file), 'machine.json'))}`;

/** How often the store was parsed, for the tests that pin a started deck to none. */
export const parsesSoFar = () => parses;

/** The lists whose entries a save reads back one by one; every other field it reads back whole. */
const LISTS = ['items', 'runs', 'records'];
/** Each entry of a tree, and each one as it was saved, to the entry a read of the files gives for it. */
const readBack = new WeakMap();

const isObject = (value) => value !== null && typeof value === 'object';

/** Makes `deck` the tree held under `key`; `saved` is the tree its entries were saved as, where a save made it. */
function hold(key, deck, saved = {}) {
  const tree = settle(draftOf(deck));
  for (const list of LISTS.filter((name) => Array.isArray(tree[name]))) {
    tree[list].forEach((entry, i) => {
      for (const known of [entry, saved[list]?.[i]]) if (isObject(known)) readBack.set(known, entry);
    });
  }
  held = { key, tree };
  return tree;
}

/** The tree of the store at `file`, from `parse()` when the files are not the ones held. */
export function treeAt(file, parse) {
  // Taken before the read, so the tree held is never older than its key: a write landing between the two is
  // parsed again on the next call, never missed.
  const key = keyOf(file);
  if (held.key === key) return held.tree;
  const deck = parse();
  parses += 1;
  return hold(key, deck);
}

/**
 * Holds `saved`, the tree just written to `file` as `bytes` bytes, as a read of the files would give it: `reread`
 * (a deck to the deck its stored form reads as) is asked only for the entries this save changed, so an untouched
 * thread stays the same object. False, and nothing held, when the size says another process wrote over it.
 */
export function keepTree(file, bytes, saved, reread) {
  const key = keyOf(file);
  if (!key.startsWith(`${file}|${bytes}:`)) return false;
  const lists = LISTS.filter((list) => Array.isArray(saved[list]));
  const deck = reread({ ...saved, ...Object.fromEntries(lists.map((list) => [list, saved[list].filter((entry) => !readBack.has(entry))])) });
  for (const list of lists) {
    const changed = deck[list].values();
    deck[list] = saved[list].map((entry) => readBack.get(entry) ?? changed.next().value);
  }
  hold(key, deck, saved);
  return true;
}
