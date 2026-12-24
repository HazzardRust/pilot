/**
 * The one tree this process holds of the store (deck-in-memory L1, L3; deck-ui-keyboard-speed A3): deep-frozen, so
 * every reader shares it, and replaced by each save. A read stats `deck.json`, to notice a file put there by hand, and
 * `machine.json`, whose roots the paths are read against; then it asks the database only for rows newer than the tree.
 */

import fs from 'node:fs';
import path from 'node:path';

import { draftOf, settle } from './deck-draft.mjs';
import { emptyDeck } from './store-file.mjs';
import { isOf, loadTree, openRows, revisionIn, saveTree } from './store-rows.mjs';
import { inDatabase, openOrRecover, readDatabase, readFileDeck, writeMarker } from './store-takeover.mjs';

let parses = 0;
/** `deck` and `machine` are the two files' stat keys as the tree was read; `rows` whether the database gave it. */
let held = { dir: null, deck: null, machine: null, rows: false, tree: null };

/** A file's identity as the key spells it; an absent file is a key too, so an empty deck is held. */
function statKey(dir, name) {
  const stat = fs.statSync(path.join(dir, name), { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.size}:${stat.mtimeNs}:${stat.ino}` : 'absent';
}

/** The identity now of the store in `dir`, never a parse: its files' stats, and the revision of its database. */
export const keyOf = (dir) => `${dir}|${statKey(dir, 'deck.json')}|${statKey(dir, 'machine.json')}|${revisionIn(dir)}`;

/** How often the whole store was read, for the tests that pin a started deck to none. */
export const parsesSoFar = () => parses;

/** The tree `rows` hold: `last` brought up to date where it is theirs, else read whole. */
function pulled(rows, last) {
  if (last && isOf(rows, last)) return loadTree(rows, last);
  parses += 1;
  return loadTree(rows);
}

/** The tree of the store in `dir`; `refuse` is `readStoreFile`'s. Nothing is written, bar the recovery of a corrupt file. */
export function treeAt(dir, refuse) {
  // Taken before the read, so the tree held is never older than its key: a write landing between the two is
  // read again on the next call, never missed.
  const now = { dir, deck: statKey(dir, 'deck.json'), machine: statKey(dir, 'machine.json') };
  const sameRoots = held.dir === dir && held.machine === now.machine;
  const same = sameRoots && held.deck === now.deck;
  if (same && !held.rows) return held.tree;
  if (same || inDatabase(dir)) {
    const tree = readDatabase(dir, (rows) => pulled(rows, sameRoots && held.rows ? held.tree : null));
    held = { ...now, rows: true, tree };
  } else {
    const deck = readFileDeck(dir, { refuse })?.deck ?? emptyDeck();
    parses += 1;
    held = { ...now, rows: false, tree: settle(draftOf(deck)) };
  }
  return held.tree;
}

/**
 * Saves `next`, edited from `before`, and holds the tree a read of the rows gives. A real `deck.json` in the way is
 * taken over first; `before`, read from that file, then stands for the same deck in the database.
 */
export function saveAt(dir, before, next) {
  const now = { dir, deck: statKey(dir, 'deck.json'), machine: statKey(dir, 'machine.json') };
  const ours = held.dir === dir && held.rows;
  const standing = ours && held.deck === now.deck;
  const rows = standing ? openRows(dir) : openOrRecover(dir);
  const from = isOf(rows, before) ? before : loadTree(rows);
  saveTree(rows, from, next);

  const last = ours && isOf(rows, held.tree) ? held : { ...now, tree: from };
  const tree = loadTree(rows, last.tree);
  const numbered = tree.decks !== from.decks;
  // A marker written here or by the take-over has a new stat key, which the next read takes.
  held = { dir, deck: standing && !numbered ? now.deck : null, machine: last.machine, rows: true, tree };
  if (!numbered) return;
  try {
    writeMarker(dir, tree);
  } catch (err) {
    console.error(`[deck] the deck in ${dir} is saved, but deck.json keeps the older deck numbers: ${err.message}`);
  }
}
