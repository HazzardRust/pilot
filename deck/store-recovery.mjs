/**
 * What the store's recovery is made of (store-durability L2, L3, A4): `deck.json.bak` read as a deck, a file set aside
 * under a dated name, never overwriting one, and a corrupt `deck.json` replaced by its backup. `store-back.mjs` writes
 * that backup, and `store-takeover.mjs` recovers a damaged database from it.
 */

import fs from 'node:fs';

import { atomicWriteFileSync } from '../hooks/lib/atomic-write.js';

/** Today as `YYYY-MM-DD`, the local date, as every dated sibling of the store is named. */
export function localDay(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/**
 * Recovers a corrupt store from its backup (A4): when `${file}.bak` reads and parses as a deck, `file` is set
 * aside by hard link (a copy where linking fails) at `${file}.corrupt-<YYYY-MM-DD>`, or `-2`, `-3` on a clash,
 * never overwriting one (L2);
 * the backup's bytes replace it; one line on stderr (deck.log, under the daemon) names both; and the restored
 * text is returned. A missing, unreadable or non-deck backup returns null, and the caller keeps its refusal.
 */
export function recoverStore(file, why) {
  const backup = `${file}.bak`;
  const raw = readDeckFile(backup);
  if (raw === null) return null;
  const aside = setAside(file, 'corrupt');
  atomicWriteFileSync(file, raw);
  console.error(`[deck] deck store ${file} ${why}: set aside as ${aside} and restored from ${backup}`);
  return raw;
}

/** Whether a parsed store is a deck: an object, not an array, with an items array. */
export function isDeck(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.items);
}

/** The text of `file` when it reads and parses as a deck, else null. */
export function readDeckFile(file) {
  let raw;
  let deck;
  try {
    raw = fs.readFileSync(file, 'utf8');
    deck = JSON.parse(raw);
  } catch {
    return null;
  }
  return isDeck(deck) ? raw : null;
}

/** Links (a copy where linking fails) `file` at `${file}.<why>-<YYYY-MM-DD>[-n]`, never overwriting one. */
export function setAside(file, why) {
  const day = localDay();
  for (let n = 1; ; n += 1) {
    const aside = `${file}.${why}-${day}${n === 1 ? '' : `-${n}`}`;
    try {
      try {
        fs.linkSync(file, aside);
      } catch (err) {
        if (err.code === 'EEXIST') throw err;
        fs.copyFileSync(file, aside, fs.constants.COPYFILE_EXCL);
      }
      return aside;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
}
