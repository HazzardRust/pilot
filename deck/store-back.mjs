/**
 * The database written back as files the previous version reads (deck-in-memory L5, A4): a version 4 `deck.json`, and
 * `machine.json` with this machine's own state beside it. `pilot store write-back` and `pilot store restore` do it with
 * the deck stopped; the running deck keeps the same two as its backup, at most an hour old (A1, `backups.mjs`).
 */

import fs from 'node:fs';
import path from 'node:path';

import { atomicWriteFileSync } from '../hooks/lib/atomic-write.js';
import { DeckRefusal } from './deck-refusal.mjs';
import { readMachine, writeMachine } from './machine.mjs';
import { DATABASE, closeStore, savedMachine, textOf, whileLocked } from './store-rows.mjs';
import { damageIn, inDatabase, inTurn, openInTurn, readDatabase, setDatabaseAside } from './store-takeover.mjs';

/** Writes the database's deck to `name` in `dir`, its machine state to `machine.json` first, each whole or not at all. */
function writeFiles(dir, name, done = () => {}) {
  const text = readDatabase(dir, textOf);
  done('read');
  // The database's switches and leases replace the file's, gone ones too; its roots, and a later build's keys, stay.
  const { coPilots, switches, ...own } = readMachine(dir);
  writeMachine(dir, { ...own, ...savedMachine(dir), roots: own.roots });
  atomicWriteFileSync(path.join(dir, name), text);
}

/**
 * The deck in `dir` back in a real `deck.json`, its database set aside. Until the database is moved both hold the same
 * deck, and `deck.json` wins, so a kill anywhere loses nothing. Another process's save is in the text, or finds
 * `deck.json` there and is refused. `done(step)` is for the tests, told `read` and `written`.
 */
export function writeBack(dir, done = () => {}) {
  const file = path.join(dir, 'deck.json');
  if (![file, path.join(dir, DATABASE)].some((at) => fs.existsSync(at))) throw new DeckRefusal(`${dir} holds no store`);
  return inTurn(dir, () => writeBackInTurn(dir, done));
}

/** `writeBack`, for a caller already in `inTurn`. */
export function writeBackInTurn(dir, done = () => {}) {
  whileLocked(openInTurn(dir), () => writeFiles(dir, 'deck.json', done));
  done('written');
  closeStore(dir);
  setDatabaseAside(dir);
  return { file: path.join(dir, 'deck.json') };
}

/**
 * Keeps the deck in `dir` as `deck.json.bak`, with `machine.json` beside it (A1): what `openOrRecover` serves when the
 * database is damaged. A damaged one, or one a real `deck.json` is about to replace, throws and leaves the last backup.
 */
export const backUpStore = (dir) => inTurn(dir, () => { // so none lands on what a write-back or a restore has put there
  if (!inDatabase(dir)) throw new Error(`deck.json in ${dir} holds a deck that is not in ${DATABASE} yet`);
  const why = damageIn(dir);
  if (why) throw new Error(`${path.join(dir, DATABASE)} is ${why}, so the last backup stays`);
  writeFiles(dir, 'deck.json.bak');
});
