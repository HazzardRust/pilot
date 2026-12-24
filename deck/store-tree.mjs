/**
 * The one tree this process holds of the store (deck-in-memory L1, L3; deck-ui-keyboard-speed A3): deep-frozen, so
 * every reader shares it, and replaced by each save. A read stats `deck.json`, to notice a file put there by hand, and
 * `machine.json`, whose roots the paths are read against; then it asks the database only for rows newer than the tree.
 */

import fs from 'node:fs';
import path from 'node:path';

import { draftOf, settle } from './deck-draft.mjs';
import { readMachine } from './machine.mjs';
import { StaleSave } from './stale-save.mjs';
import { emptyDeck } from './store-file.mjs';
import { DATABASE, fileAt, heldRows, isOf, loadTree, revisionIn, saveTree, whileLocked } from './store-rows.mjs';
import { inDatabase, openOrRecover, readDatabase, readFileDeck, serves, writeMarker } from './store-takeover.mjs';

let parses = 0;
/** `deck` is its file's stat key and `machine` its `machineKey` as the tree was read; `rows` whether the database gave it. */
let held = { dir: null, deck: null, machine: null, rows: false, tree: null };
/** Each tree read from a `deck.json`: that file, as its directory and stat key. */
const fromFile = new WeakMap();

/** A file's identity as the key spells it; an absent file is a key too, so an empty deck is held. */
function statKey(dir, name) {
  const stat = fs.statSync(path.join(dir, name), { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.size}:${stat.mtimeNs}:${stat.ino}` : 'absent';
}

const NO_ROOTS = '{}';
let roots = { stat: null, key: NO_ROOTS };
/**
 * What a tree is read against in `machine.json`: the roots given by hand, and the rest of the file only where no
 * database holds the machine state, since the hourly backup writes it anew.
 */
function machineKey(dir) {
  const own = statKey(dir, 'machine.json');
  if (own === 'absent') return NO_ROOTS;
  const stat = `${dir}|${own}`;
  if (!fs.existsSync(path.join(dir, DATABASE))) return stat;
  if (roots.stat !== stat) roots = { stat, key: JSON.stringify(readMachine(dir).roots) };
  return roots.key;
}

/** The identity now of the store in `dir`, never a parse of the deck: its file's stat, its roots, and its database's file and revision. */
export const keyOf = (dir) => `${dir}|${statKey(dir, 'deck.json')}|${machineKey(dir)}|${fileAt(path.join(dir, DATABASE))}|${revisionIn(dir)}`;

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
  const now = { dir, deck: statKey(dir, 'deck.json'), machine: machineKey(dir) };
  const sameRoots = held.dir === dir && held.machine === now.machine;
  const same = sameRoots && held.deck === now.deck;
  if (same && !held.rows) return held.tree;
  if (same || inDatabase(dir)) {
    const tree = readDatabase(dir, (rows) => pulled(rows, sameRoots && held.rows ? held.tree : null));
    held = { ...now, rows: true, tree };
  } else {
    const deck = readFileDeck(dir, { refuse })?.deck ?? emptyDeck();
    parses += 1;
    if (statKey(dir, 'deck.json') !== now.deck) return treeAt(dir, refuse); // recovered, or written, as it was read
    held = { ...now, rows: false, tree: settle(draftOf(deck)) };
    fromFile.set(held.tree, `${dir}|${now.deck}`);
  }
  return held.tree;
}

/**
 * What `rows` hold of the deck `before` was read from. A tree of no database is one read from a `deck.json`, which
 * stands for the rows just taken over from it: `file` is that file, and the take-over is its database's first revision.
 * Any other was read before the database was replaced, or its own save failed, so what was saved since is unknown.
 */
function sameIn(rows, before, file) {
  if (isOf(rows, before)) return before;
  const tree = loadTree(rows);
  if (fromFile.get(before) !== file || rows.last.get().rev !== 1) throw new StaleSave();
  return tree;
}

/**
 * Saves `next`, edited from `before`, and holds the tree a read of the rows gives. A real `deck.json` in the way is
 * taken over first. Throws `StaleSave` when the deck was saved, or another put in its place, since `before`.
 */
export function saveAt(dir, before, next) {
  const now = { dir, deck: statKey(dir, 'deck.json'), machine: machineKey(dir) };
  const ours = held.dir === dir && held.rows;
  const standing = ours && held.deck === now.deck ? heldRows(dir) : undefined;
  let file = null; // the one taken over: another process may have put it there while this one waited its turn
  const rows = standing ?? openOrRecover(dir, () => { file = statKey(dir, 'deck.json'); });
  const from = sameIn(rows, before, `${dir}|${file}`);
  // The marker just looked at, untouched, is not read again: that would be a file opened at every press.
  const stands = () => serves(dir, rows, () => standing && statKey(dir, 'deck.json') === now.deck);
  saveTree(rows, from, next, stands);

  const last = ours && isOf(rows, held.tree) ? held : { ...now, tree: from };
  const tree = loadTree(rows, last.tree);
  const numbered = tree.decks !== from.decks;
  // A marker written here or by the take-over has a new stat key, which the next read takes.
  held = { dir, deck: standing && !numbered ? now.deck : null, machine: last.machine, rows: true, tree };
  if (!numbered) return;
  try {
    whileLocked(rows, () => { if (stands()) writeMarker(dir, tree); }); // never over a deck.json written back since
  } catch (err) {
    console.error(`[deck] the deck in ${dir} is saved, but deck.json keeps the older deck numbers: ${err.message}`);
  }
}
