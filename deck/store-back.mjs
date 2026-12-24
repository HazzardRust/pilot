/**
 * The database written back as files the previous version reads (deck-in-memory L5, A4): a version 4 `deck.json`, and
 * `machine.json` with this machine's own state beside it. `pilot store write-back` and `pilot store restore` do it with
 * the deck stopped; the running deck keeps the same two as its backup, at most an hour old (A1).
 */

import fs from 'node:fs';
import path from 'node:path';

import { atomicWriteFileSync } from '../hooks/lib/atomic-write.js';
import { held } from './hold-log.mjs';
import { readMachine, writeMachine } from './machine.mjs';
import { offMain } from './off-main.mjs';
import { DeckRefusal } from './store-core.mjs';
import { storeDir } from './store-dir.mjs';
import { DATABASE, closeStore, savedMachine, textOf } from './store-rows.mjs';
import { damageIn, inDatabase, openOrRecover, readDatabase, setDatabaseAside } from './store-takeover.mjs';
import { textKey } from './store-text.mjs';

/** Writes the database's deck to `name` in `dir`, its machine state to `machine.json` first, each whole or not at all. */
function writeFiles(dir, name) {
  const text = readDatabase(dir, textOf);
  // The database's switches and leases replace the file's, gone ones too; its roots, and a later build's keys, stay.
  const { coPilots, switches, ...own } = readMachine(dir);
  writeMachine(dir, { ...own, ...savedMachine(dir), roots: own.roots });
  atomicWriteFileSync(path.join(dir, name), text);
}

/**
 * The deck in `dir` back in a real `deck.json`, its database set aside. Until the database is moved both hold the same
 * deck, and `deck.json` wins, so a kill anywhere loses nothing.
 */
export function writeBack(dir) {
  const file = path.join(dir, 'deck.json');
  if (![file, path.join(dir, DATABASE)].some((at) => fs.existsSync(at))) throw new DeckRefusal(`${dir} holds no store`);
  openOrRecover(dir);
  writeFiles(dir, 'deck.json');
  closeStore(dir);
  setDatabaseAside(dir);
  return { file };
}

/**
 * Keeps the deck in `dir` as `deck.json.bak`, with `machine.json` beside it (A1): what `openOrRecover` serves when the
 * database is damaged. A damaged one, or one a real `deck.json` is about to replace, throws and leaves the last backup.
 */
export function backUpStore(dir) {
  if (!inDatabase(dir)) throw new Error(`deck.json in ${dir} holds a deck that is not in ${DATABASE} yet`);
  const why = damageIn(dir);
  if (why) throw new Error(`${path.join(dir, DATABASE)} is ${why}, so the last backup stays`);
  writeFiles(dir, 'deck.json.bak');
}

/**
 * Backs the store in use up now, then every `everyMs` when its deck has changed since, on a worker thread (A1). One that
 * fails is said on stderr and tried again the next time. Returns stop().
 */
export function startBackups({ everyMs = 3_600_000 } = {}) {
  const dir = storeDir();
  let kept = null;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const key = textKey(dir); // before the read, so a change during it is backed up the next time
      if (key === kept) return;
      await offMain('./store-back.mjs', 'backUpStore', dir);
      kept = key;
    } catch (err) {
      console.error(`[deck] the backup was not written: ${err.message}`);
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => held('timer:backup', run), everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
