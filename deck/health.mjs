/**
 * `GET /api/health`'s answer: who this deck is, where it serves, where its cursor stands,
 * and which plugin version has been serving since when (daemon-lifecycle spec 3). Its own
 * module so the route table stays under the deck's line bar.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { awakeState } from './awake.mjs';
import { noticeTally } from './notice-tally.mjs';
import { isCheckout } from './spawn-root.mjs';
import { currentSeq, deckSnapshot, storeDir, storeFile } from './store.mjs';
import { deckUrl } from './tools.mjs';
import { PLUGIN_COMMIT, PLUGIN_VERSION } from './version.mjs';

/** When this daemon started serving: the module loads once per process. */
const STARTED_AT = new Date().toISOString();

/** The directory holding this daemon's package.json, and whether it is a checkout (deck-spawn-root spec 8). */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECKOUT = isCheckout(ROOT);

/**
 * How big the store is, for Rune's speed row (rune-polish spec 3, L2): `deck.json`'s size from a stat and
 * its item count from the shared snapshot, so health never parses the store itself (ADR 0236 A3). A deck
 * that has never been written has no file and says zero.
 */
function storeSize() {
  let bytes = 0;
  try {
    bytes = fs.statSync(storeFile()).size;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return { bytes, items: deckSnapshot().items.length };
}

export const healthOf = () => ({
  ok: true,
  pid: process.pid,
  url: deckUrl(),
  seq: currentSeq(),
  rss: process.memoryUsage().rss,
  version: PLUGIN_VERSION,
  // The commit this deck was installed from when it started, or null (installed-commit spec 2).
  commit: PLUGIN_COMMIT,
  startedAt: STARTED_AT,
  root: ROOT,
  // The store directory this daemon serves: what tells one scratch deck from another (process-records spec 6).
  dir: storeDir(),
  checkout: CHECKOUT,
  // Whether this deck holds the keep-awake request now, which `pilot doctor` reads (stay-awake L6).
  awake: awakeState(),
  store: storeSize(),
  // Change notices by source, sent and unwritten (press-read-once spec 5): names and counts only.
  notices: noticeTally(),
});
