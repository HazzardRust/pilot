/**
 * The one door to the store for everything outside it (deck-in-memory S3): the commands, the archive, the health
 * answer and the scripts ask here, so only this file and the store's own know where the store is. It never writes:
 * `readDeck` may migrate or recover, so no reader here calls it.
 */

import fs from 'node:fs';
import path from 'node:path';

import { readDeckFile } from './store-recovery.mjs';

const fileIn = (dir) => path.join(dir, 'deck.json');

/**
 * The store in `dir` as version 4 `deck.json` text with no machine state, or null when it is missing or unreadable.
 * A store no deck has opened since an older version comes back as it stands, its `version` saying so.
 */
export function storeText(dir) {
  return readDeckFile(fileIn(dir));
}

/** What `storeText(dir)` is held by: it changes whenever the text would, and costs a stat, never a parse. */
export function textKey(dir) {
  const stat = fs.statSync(fileIn(dir), { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.size}:${stat.mtimeNs}:${stat.ino}` : 'absent';
}

/** The store's size on disk in bytes, 0 when there is none: what health reports. */
export function storeBytes(dir) {
  return fs.statSync(fileIn(dir), { throwIfNoEntry: false })?.size ?? 0;
}
