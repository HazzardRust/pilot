/**
 * Moving a real `deck.json` into the database, and what stands in its place (deck-in-memory L5-L7). A `deck.json` that
 * holds a deck always wins over the database beside it, so an import, a restore, a file put there by hand and the
 * previous version all come back in by this one way. Only the daemon's start and the first save call it, never a read.
 *
 * What it leaves in `deck.json` is the marker: version 5, which an older plugin refuses to open, where the threads
 * are, and the deck numbers, so the status line reads a small file.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { atomicWriteFileSync, privateDir, renameRetrying } from '../hooks/lib/atomic-write.js';
import { hostPlatform } from '../hooks/lib/platform.js';
import { draftOf, settle } from './deck-draft.mjs';
import { readMachine, rootsOf } from './machine.mjs';
import { openDatabase } from './sqlite.mjs';
import { toStored } from './store-codec.mjs';
import { refuseGateHomeWrite } from './store-dir.mjs';
import { emptyDeck, keepOriginal, readStoreFile, unreadableStore } from './store-file.mjs';
import { isDeck, localDay, setAside } from './store-recovery.mjs';
import { DATABASE, closeStore, loadTree, openRows, readRows, saveTree, savedMachine } from './store-rows.mjs';

const MARKER_VERSION = 5;
const BUILDING = `${DATABASE}.new`;
/** What SQLite keeps beside a database while it is open, or after a kill. */
const BESIDE = ['-wal', '-shm', '-journal'];

const fileIn = (dir) => path.join(dir, 'deck.json');

/** What `deck.json` in `dir` is: `absent`, the `marker`, a `deck` (one of a newer version too, which is refused), or `broken`. */
function standing(dir) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(fileIn(dir), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return 'absent';
    if (err instanceof SyntaxError) return 'broken';
    throw err;
  }
  if (value?.version === MARKER_VERSION && value.store === DATABASE) return 'marker';
  return isDeck(value) || value?.version >= MARKER_VERSION ? 'deck' : 'broken';
}

/** Whether the deck in `dir` is its database's: a marker says so, or no deck stands in `deck.json` to win over it. */
export function inDatabase(dir) {
  const found = standing(dir);
  return found === 'marker' || (found !== 'deck' && fs.existsSync(path.join(dir, DATABASE)));
}

/**
 * The deck in `dir`'s own `deck.json` as `readStoreFile` gives it. Its live tickets, landings, sessions, leases and
 * switches are those of the database beside it, where there is one: `machine.json` stopped following them at the take-over.
 */
export function readFileDeck(dir, options) {
  let saved = null;
  try {
    saved = savedMachine(dir);
  } catch (err) {
    console.error(`[deck] database ${path.join(dir, DATABASE)} does not read, so the live tickets and sessions are machine.json's: ${err.message}`);
  }
  return readStoreFile(fileIn(dir), { ...options, saved });
}

/** Puts the marker of `tree`, the deck the database in `dir` holds, in `deck.json`. */
export function writeMarker(dir, tree) {
  const roots = rootsOf(readMachine(dir), os.homedir(), hostPlatform());
  const { stored } = toStored({ decks: tree.decks }, roots);
  atomicWriteFileSync(refuseGateHomeWrite(fileIn(dir)), `${JSON.stringify({ version: MARKER_VERSION, store: DATABASE, decks: stored.decks }, null, 2)}\n`);
}

/** Keeps the database in `dir` as `deck.db.replaced-<day>[-n]`, with the saves a kill left in its log. */
function setDatabaseAside(dir) {
  const file = path.join(dir, DATABASE);
  if (fs.existsSync(file)) {
    try {
      openDatabase(file).close(); // moves its log into it
    } catch (err) {
      console.error(`[deck] database ${file} does not open, so it is set aside as it is: ${err.message}`);
    }
  }
  const left = ['', ...BESIDE].filter((end) => fs.existsSync(file + end));
  if (left.length === 0) return;
  const day = localDay();
  let aside;
  for (let n = 1; aside === undefined || ['', ...BESIDE].some((end) => fs.existsSync(aside + end)); n += 1) {
    aside = `${file}.replaced-${day}${n === 1 ? '' : `-${n}`}`;
  }
  // The log goes too: SQLite would replay one left behind into whatever database is put here next. The database itself
  // stays until the new one is renamed over it, so a kill between the two leaves the live tickets it holds.
  for (const end of left) {
    if (end !== '') renameRetrying(file + end, aside + end);
    else {
      try {
        fs.linkSync(file, aside);
      } catch {
        fs.copyFileSync(file, aside, fs.constants.COPYFILE_EXCL);
      }
    }
  }
}

/**
 * Moves the deck in `deck.json` into the database, when it holds one (L6): keeps its bytes, builds the database under
 * another name, renames it into place, then puts the marker down. Until that last step `deck.json` is the deck, so a
 * kill anywhere costs only a repeat. `done(step)` is for the tests, told each step as it ends.
 */
export function takeOver(dir, done = () => {}) {
  const file = refuseGateHomeWrite(fileIn(dir));
  const found = standing(dir);
  if (found === 'marker') return;
  if (found !== 'deck' && fs.existsSync(path.join(dir, DATABASE))) {
    // Nothing in deck.json to win: the database is the deck, and only its marker is missing.
    const tree = readDatabase(dir, (rows) => loadTree(rows));
    if (found === 'broken') console.error(`[deck] deck store ${file} is no marker and no deck: set aside as ${setAside(file, 'corrupt')}`);
    writeMarker(dir, tree);
    return;
  }

  privateDir(dir, {
    onKept: (err) => console.error(`[deck] store dir ${dir} keeps the mode its owner set: ${err.message}`),
  });
  const read = readFileDeck(dir);
  if (read) keepOriginal(file, read.raw, read.version);
  done('kept');

  for (const end of ['', ...BESIDE]) fs.rmSync(path.join(dir, BUILDING + end), { force: true });
  const tree = settle(draftOf(read?.deck ?? emptyDeck()));
  try {
    saveTree(openRows(dir, BUILDING), null, tree);
  } finally {
    closeStore(dir, BUILDING);
  }
  fs.chmodSync(path.join(dir, BUILDING), 0o600); // the store is its owner's alone, as deck.json is
  done('built');

  closeStore(dir);
  setDatabaseAside(dir);
  renameRetrying(path.join(dir, BUILDING), path.join(dir, DATABASE));
  done('renamed');

  writeMarker(dir, tree);
  done('marked');
}

const refusal = (dir, why) => unreadableStore(fileIn(dir), `says its threads are in ${DATABASE}, which is ${why}`);

/** Refuses a missing database: it is never made here, where it would hide a loss. */
function requireDatabase(dir) {
  if (!fs.existsSync(path.join(dir, DATABASE))) throw refusal(dir, 'missing');
}

/** `rows`, refused when they hold nothing: a deck saved to them would hide a loss as well. */
function filled(rows) {
  if (!rows.last.get().rev) throw refusal(rows.dir, 'empty');
  return rows;
}

/** What `use` makes of the database in `dir`, for a read: it writes nothing and takes nothing over. */
export function readDatabase(dir, use) {
  requireDatabase(dir);
  return readRows(dir, (rows) => use(filled(rows)));
}

/** The database of the store in `dir`, held open to save to, a real `deck.json` there taken over first. */
export function openOrRecover(dir) {
  takeOver(dir);
  requireDatabase(dir);
  return filled(openRows(dir));
}
