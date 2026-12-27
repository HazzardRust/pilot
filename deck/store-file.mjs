/**
 * A `deck.json` that holds a deck, of any version this plugin ever wrote (deck-in-memory L5): read, recovered from its
 * backup when it is corrupt, and upgraded in memory. It never writes the upgrade: `store-takeover.mjs` moves the deck
 * into the database, at the daemon's start or the first save.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { hostPlatform } from '../hooks/lib/platform.js';
import { KIND_TICKET } from './items.mjs';
import { readMachine, rootsOf } from './machine.mjs';
import { fromStored, upgradeV3 } from './store-codec.mjs';
import { refuseGateHomeWrite } from './store-dir.mjs';
import { readAs } from './store-read-as.mjs';
import { isDeck, localDay, recoverStore } from './store-recovery.mjs';

export const STORE_VERSION = 4;
/** The last version that holds absolute paths: what `upgradeStore` ends at and `upgradeV3` takes (portable-store L6). */
const ABSOLUTE_PATHS_VERSION = 3;

/** A deck nothing was ever posted on. */
export function emptyDeck() {
  return { version: STORE_VERSION, items: [], runs: [], seq: 0, deckSeq: 0, decks: {}, grantsStamped: true };
}

/**
 * The one way the deck says "I will not touch this file": what is wrong with it, and
 * the one thing the human can do about it. Parsing is only half of readable — a file
 * that parses but is not a deck of this version would otherwise be read as an empty
 * deck and then overwritten by the next post, which is the one outcome worth avoiding.
 */
export function unreadableStore(file, what) {
  return new Error(
    `deck store ${file} ${what}. ` +
      'It has been left untouched; move it aside to start a fresh deck.',
  );
}

/**
 * Red is planning and green is concluding from version 2 (yellow-lane L9, A4, ADR 0147): a version 1
 * deck has each ticket's `green` and `red` swapped, once, and becomes version 2, so every ticket keeps its
 * queue. Version 3 (co-pilot-tickets L6, L13) renames the stored spellings below, keeping every item's
 * id, state, order, body and author (A5). A version 3 deck comes back as it is. One way: an older plugin
 * refuses the newer file.
 */
export function upgradeStore(deck) {
  if (deck.version !== 1 && deck.version !== 2) return deck;
  fromV2Spelling(deck);
  if (deck.version === 1) {
    const swap = { green: 'red', red: 'green' };
    deck.items = deck.items.map((item) => (item?.kind === KIND_TICKET && Object.hasOwn(swap, item.state) ? { ...item, state: swap[item.state] } : item));
  }
  deck.version = ABSOLUTE_PATHS_VERSION;
  return deck;
}

/**
 * The v2 spelling to the v3 one, in place (spec 3, L13, a §7 exception by path): the kind and the item
 * field, the live co-pilot per repository and its key, each repository's co-pilot switch record, a
 * switch reply's lane, and each run record's ticket id. A key keeps its place in its object.
 */
function fromV2Spelling(deck) {
  const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const renamed = (object, from, to) => (isMap(object) && Object.hasOwn(object, from) ? Object.fromEntries(Object.entries(object).map(([key, value]) => [key === from ? to : key, value])) : object);
  const lane = (reply) => (reply?.switch?.lane === 'foreman' ? { ...reply, switch: { ...reply.switch, lane: 'coPilot' } } : reply);
  deck.items = deck.items.map((item) => {
    if (!isMap(item)) return item;
    const next = renamed(item.kind === 'task' ? { ...item, kind: 'ticket' } : item, 'task', 'ticket');
    return Array.isArray(next.replies) ? { ...next, replies: next.replies.map(lane) } : next;
  });
  if (Object.hasOwn(deck, 'foremen')) {
    deck.coPilots = isMap(deck.foremen) ? Object.fromEntries(Object.entries(deck.foremen).map(([key, entry]) => [key, renamed(entry, 'task', 'ticket')])) : deck.foremen;
    delete deck.foremen;
  }
  if (isMap(deck.switches)) deck.switches = Object.fromEntries(Object.entries(deck.switches).map(([key, lanes]) => [key, renamed(lanes, 'foreman', 'coPilot')]));
  if (Array.isArray(deck.records)) deck.records = deck.records.map((entry) => (isMap(entry) ? { ...entry, record: renamed(entry.record, 'task', 'ticket') } : entry));
}

/**
 * Before the first write of a newer version, the old file's bytes go to `deck.v<n>-<YYYY-MM-DD>.json` (the local
 * date) beside it, once (L10). A backup there with the same bytes is this store's, kept; one with other bytes (a
 * truncated copy, another store the same day) is kept too, and the copy goes to `-2`, `-3` and on. The copy is
 * written to a temporary file and linked into place, so a backup is whole or absent and never overwritten. Any
 * failure throws as an unreadable store naming the backup, before the store is written.
 */
export function keepOriginal(file, raw, version) {
  const day = localDay();
  const dir = path.dirname(refuseGateHomeWrite(file));
  const tmp = path.join(dir, `deck.v${version}-${day}.${process.pid}.tmp`);
  let backup = path.join(dir, `deck.v${version}-${day}.json`);
  try {
    fs.rmSync(tmp, { force: true }); // one a kill left would keep its own mode
    fs.writeFileSync(tmp, raw, { encoding: 'utf8', mode: 0o600 });
    for (let n = 2; ; n += 1) {
      try {
        fs.linkSync(tmp, backup);
        return;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
        if (fs.readFileSync(backup, 'utf8') === raw) return;
      }
      backup = path.join(dir, `deck.v${version}-${day}-${n}.json`);
    }
  } catch (err) {
    throw unreadableStore(file, `could not be backed up to ${backup} before its upgrade (${err.message}), so it was not upgraded`);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}


/**
 * The deck `file` holds as `{ deck, raw, version }`, its bytes and their version beside it, or null when there is no
 * file. A corrupt store, one that does not parse or is not a deck, is recovered from `deck.json.bak` once and read
 * again (store-durability A4); with no readable backup it keeps its refusal. A version this deck does not read
 * is not corrupt and is never recovered (L3).
 * `refuse(what)` may throw where the file needs the main thread; `saved` is the machine state to read it with, where a
 * database beside it holds a newer one than `machine.json`.
 */
export function readStoreFile(file, { refuse = () => {}, saved = null, recovered = false } = {}) {
  let raw;
  try {
    const fd = fs.openSync(file, 'r'); // where the tests count a read of the store
    try {
      raw = fs.readFileSync(fd, 'utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }

  const corrupt = (what) => {
    refuse(`${what}, so it needs recovering`);
    if (!recovered && recoverStore(file, what) !== null) return readStoreFile(file, { refuse, saved, recovered: true });
    throw unreadableStore(file, what);
  };
  let deck;
  try {
    deck = JSON.parse(raw);
  } catch (err) {
    return corrupt(`is not readable JSON (${err.message})`);
  }

  // Only a newer version keeps the refusal (L3); anything else that is not a deck this reads is corrupt (spec 3).
  if (Number.isInteger(deck?.version) && deck.version > STORE_VERSION) {
    throw unreadableStore(file, `is version ${deck.version}, and this deck reads version ${STORE_VERSION}`);
  }
  if (!isDeck(deck) || ![1, 2, 3, STORE_VERSION].includes(deck.version)) {
    return corrupt(`holds ${raw.slice(0, 80)}, which is not a deck`);
  }

  const { version } = deck;
  const own = readMachine(path.dirname(file));
  const machine = saved ? { ...saved, roots: own.roots } : own;
  const roots = rootsOf(machine, os.homedir(), hostPlatform()); // derived each call, overrides stored (L3)
  try {
    deck = fromStored(version === STORE_VERSION ? deck : upgradeV3(upgradeStore(deck), roots), machine, roots);
  } catch (err) {
    throw unreadableStore(file, `holds a path this deck cannot read (${err.message})`); // refused, never recovered over
  }
  readAs(deck);
  // The sub-deck is gone (yellow-agent L10): a run 0.7.19 stored under a `parent` is not this deck's, live or
  // not, so it reads absent and the next write drops it.
  if (Array.isArray(deck.runs)) deck.runs = deck.runs.filter((run) => typeof run?.parent !== 'string');
  // Implementation mode is gone (pilot-branch L8): a stored entry reads absent, and the next write drops it (L7).
  delete deck.mode;
  return { deck, raw, version };
}
