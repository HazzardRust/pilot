/**
 * The one door to the store for everything outside it (deck-in-memory S3): the commands, the archive, the health
 * answer and the scripts ask here, so only this file and the store's own know where the store is. It never writes:
 * `readDeck` may recover a corrupt file, so no reader here calls it. A `deck.json` that holds a deck is the store; else
 * the database beside it is.
 */

import fs from 'node:fs';
import path from 'node:path';

import { readDeckFile } from './store-recovery.mjs';
import { BESIDE, DATABASE, revisionIn, statKey, textOf } from './store-rows.mjs';
import { readDatabase } from './store-takeover.mjs';

const fileIn = (dir) => path.join(dir, 'deck.json');

/**
 * The store in `dir` as version 4 `deck.json` text with no machine state, or null when it is missing or unreadable.
 * A store no deck has opened since an older version comes back as it stands, its `version` saying so.
 */
export function storeText(dir) {
  const real = readDeckFile(fileIn(dir)); // null for a marker too, which is no deck
  if (real !== null || !fs.existsSync(path.join(dir, DATABASE))) return real;
  try {
    return readDatabase(dir, textOf);
  } catch (err) {
    console.error(`[deck] database ${path.join(dir, DATABASE)} does not read: ${err.message}`);
    return null;
  }
}

/** What `storeText(dir)` is held by: it changes whenever the text would, and costs a stat and a revision, never a parse. */
export function textKey(dir) {
  return `${statKey(dir, 'deck.json')}|${revisionIn(dir)}`;
}

/** The store's size on disk in bytes, its database and what SQLite keeps beside that included, 0 when there is none: what health reports. */
export function storeBytes(dir) {
  const size = (name) => fs.statSync(path.join(dir, name), { throwIfNoEntry: false })?.size ?? 0;
  return ['', ...BESIDE].reduce((sum, end) => sum + size(DATABASE + end), size('deck.json'));
}
