/**
 * The deck as rows of `deck.db` (deck-in-memory L1, L4): one row a thread, one a run record, one each other top-level
 * field. A save writes only the rows whose value is another object than the one the last tree held, in one
 * transaction; a load gives a tree back, or brings an older one up to date from the rows newer than it.
 *
 * `body` is the portable stored form (ADR 0230) and `machine` what of the row belongs to this machine, so an export
 * leaves that column out. Both null marks a deleted row, kept so another connection sees it go. A row's place is
 * `pos`, with room between two, so moving one thread writes one row.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { hostPlatform } from '../hooks/lib/platform.js';
import { draftOf, settle } from './deck-draft.mjs';
import { emptyMachine, readMachine, rootsOf } from './machine.mjs';
import { openDatabase } from './sqlite.mjs';
import { StaleSave } from './stale-save.mjs';
import { fromStored, toStored } from './store-codec.mjs';
import { refuseGateHomeWrite } from './store-dir.mjs';
import { readAs } from './store-read-as.mjs';

export const DATABASE = 'deck.db';
/** What SQLite keeps beside a database while it is open, or after a kill. */
export const BESIDE = ['-wal', '-shm', '-journal'];

/** The fields kept one row an entry, while they have entries; every other field, or an empty one of these, is one row. */
const LISTS = ['items', 'records'];
const TOP = 'top';
const GROUPS = [...LISTS, TOP];
/** The room left between two neighbours, so rows are placed between them without moving either. */
const STRIDE = 2 ** 20;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS part (
    list TEXT NOT NULL, id TEXT NOT NULL, pos INTEGER NOT NULL, rev INTEGER NOT NULL, body TEXT, machine TEXT,
    PRIMARY KEY (list, id));
  CREATE INDEX IF NOT EXISTS part_rev ON part (rev);`;

/** The databases this process holds open, by file. */
const open = new Map();
/** Each tree a database gave or took: that database's `mark`, its revision then, and the row behind each of its values. */
const known = new WeakMap();

/** Which file stands at `file`, the same after a rename; undefined for none. */
export function fileAt(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat && `${stat.dev}:${stat.ino}`;
}

/** `name` in `dir` as a held tree or text is keyed by: it changes when the file does; an absent file is a key too. */
export function statKey(dir, name) {
  const stat = fs.statSync(path.join(dir, name), { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.size}:${stat.mtimeNs}:${stat.ino}` : 'absent';
}

/** How many of the rows hold a body or machine state that is no JSON. */
export const unreadableRows = (rows) => rows.db.prepare('SELECT count(*) AS bad FROM part WHERE json_valid(body) = 0 OR json_valid(machine) = 0').get().bad;

/**
 * `db`, whose schema is there, as the rows of `dir`, read from the file `at`. Its `mark` is a number drawn when it was
 * made and that file, since a copy has the number too, so no tree is taken for another's.
 */
const rowsOn = (dir, db, at) => ({
  dir,
  db,
  at,
  mark: `${db.prepare('PRAGMA user_version').get().user_version}|${at}`,
  // Named, or SQLite walks every row in key order to save the sort: 6.6 ms on a 7 MB deck, against 0.02 for no new row.
  newer: db.prepare('SELECT list, id, pos, rev, body, machine FROM part INDEXED BY part_rev WHERE rev > ? ORDER BY list, pos'),
  last: db.prepare('SELECT max(rev) AS rev FROM part'),
});

/** The database this process holds open in `dir`, if any; closed, and none, once another file stands in its place. */
export function heldRows(dir, name = DATABASE) {
  const file = path.join(dir, name);
  const rows = open.get(file);
  if (!rows || rows.at === fileAt(file)) return rows;
  closeStore(dir, name);
  return undefined;
}

/** The database in `dir`, created when absent and held open until `closeStore`: what a save writes to. */
export function openRows(dir, name = DATABASE) {
  const held = heldRows(dir, name);
  if (held) return held;
  const file = path.join(dir, name);
  refuseGateHomeWrite(path.join(dir, 'deck.json')); // the gate names the home store by its deck.json
  const at = fileAt(file); // before it opens, so one put there meanwhile is seen as another
  const db = openDatabase(file);
  try {
    db.exec(SCHEMA);
    if (db.prepare('PRAGMA user_version').get().user_version === 0) db.exec(`PRAGMA user_version = ${crypto.randomInt(1, 2 ** 31)}`);
    const rows = {
      ...rowsOn(dir, db, at ?? fileAt(file)),
      put: db.prepare(`INSERT INTO part (list, id, pos, rev, body, machine) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (list, id) DO UPDATE SET pos = excluded.pos, rev = excluded.rev, body = excluded.body, machine = excluded.machine`),
    };
    open.set(file, rows);
    return rows;
  } catch (err) {
    db.close();
    throw err;
  }
}

/**
 * What `use` makes of the database in `dir`, which must be there: over the connection this process saves with, else one
 * that only reads and is closed again, since Windows moves no file another connection holds.
 */
export function readRows(dir, use) {
  const held = heldRows(dir);
  if (held) return use(held);
  const file = path.join(dir, DATABASE);
  const at = fileAt(file);
  const db = openDatabase(file, { readOnly: true });
  try {
    return use(rowsOn(dir, db, at));
  } finally {
    db.close();
  }
}

/** The revision of the database in `dir`, which every save raises; '' when there is none to read. */
export function revisionIn(dir) {
  if (!fs.existsSync(path.join(dir, DATABASE))) return '';
  try {
    return String(readRows(dir, (rows) => rows.last.get().rev));
  } catch {
    return ''; // one that does not open has no text either; the read of the deck says why
  }
}

/** Whether the database behind `rows` gave `tree`, or took it. */
export const isOf = (rows, tree) => known.get(tree)?.mark === rows.mark;

/** The revision and row of `tree`, refused when it is another database's; for no tree, those of an empty database. */
function knownOf(rows, tree, refusal) {
  if (!tree) return { rev: 0, items: [], records: [], top: [] };
  if (!isOf(rows, tree)) throw new TypeError(refusal);
  return known.get(tree);
}

/** Closes the database in `dir` when this process has it open, so its file can be moved or removed. */
export function closeStore(dir, name = DATABASE) {
  const file = path.join(dir, name);
  const rows = open.get(file);
  open.delete(file);
  rows?.db.close();
}

const rootsIn = (dir) => rootsOf(readMachine(dir), os.homedir(), hostPlatform());

/** Whether `tree` keeps `list` one row an entry. */
const inRows = (tree, list) => Array.isArray(tree[list]) && tree[list].length > 0;

/** The parts of `tree` as rows hold them: `name` is the id a part has of itself, absent on a record. */
function partsOf(tree) {
  const listed = LISTS.filter((list) => inRows(tree, list));
  const top = Object.entries(tree).filter(([key, value]) => !listed.includes(key) && value !== undefined);
  return {
    items: listed.includes('items') ? tree.items.map((value) => ({ name: typeof value?.id === 'string' ? value.id : undefined, value })) : [],
    records: listed.includes('records') ? tree.records.map((value) => ({ value })) : [],
    top: top.map(([name, value]) => ({ name, value })),
  };
}

/**
 * The row each of `parts` goes in, given `rows`, those the last tree had: its own by name, else the one that held the
 * same object, else one an edited nameless part left free, else a new one. `gone` is the keys no part took.
 */
function keyed(rows, parts) {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const byValue = new Map(rows.map((row) => [row.value, row]));
  const free = new Set(byKey.keys());
  const taken = new Set();
  const take = (key, value) => {
    free.delete(key);
    taken.add(key);
    const row = byKey.get(key);
    return { key, pos: row?.pos, value, changed: !row || row.value !== value };
  };
  const first = parts.map(({ name, value }) => {
    if (name !== undefined) return taken.has(name) ? null : take(name, value);
    const same = byValue.get(value);
    return same && free.has(same.key) ? take(same.key, value) : null;
  });
  let count = 0;
  const nameless = () => {
    for (const key of free) if (key.startsWith('#')) return key;
    do count += 1; while (byKey.has(`#${count}`) || taken.has(`#${count}`));
    return `#${count}`;
  };
  const next = first.map((row, i) => row ?? take(nameless(), parts[i].value));
  return { next, gone: [...free] };
}

/** Of the unchanged `rows`, the most that can stay where they are: their longest run of rising places, as a set of indexes. */
function staying(rows) {
  const tails = []; // tails[n]: the index ending the lowest rising run of length n + 1
  const back = [];
  rows.forEach(({ pos, changed }, i) => {
    if (changed) return; // it is written anyway, so its place is free to move
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (rows[tails[mid]].pos < pos) low = mid + 1;
      else high = mid;
    }
    back[i] = tails[low - 1];
    tails[low] = i;
  });
  const kept = new Set();
  for (let i = tails.at(-1); i !== undefined; i = back[i]) kept.add(i);
  return kept;
}

/** Gives every row of `rows` a place, in order, moving the fewest; a gap with no room left renumbers them all. */
function place(rows) {
  const kept = staying(rows);
  const move = (row, pos) => {
    row.changed ||= row.pos !== pos;
    row.pos = pos;
  };
  for (let from = 0; from < rows.length; from += 1) {
    if (kept.has(from)) continue;
    let to = from;
    while (to < rows.length && !kept.has(to)) to += 1;
    const low = rows[from - 1]?.pos;
    const high = rows[to]?.pos;
    const count = to - from;
    const step = low === undefined || high === undefined ? STRIDE : Math.floor((high - low) / (count + 1));
    if (step < 1) return rows.forEach((row, i) => move(row, i * STRIDE));
    const start = low ?? (high === undefined ? 0 : high - STRIDE * (count + 1));
    for (let i = from; i < to; i += 1) move(rows[i], start + step * (i - from + 1));
    from = to;
  }
}

/** The changed `rows` as `[list, row, body, machine]`, encoded in one pass over just them. */
function encoded(rows, roots) {
  const changed = Object.fromEntries(GROUPS.map((group) => [group, rows[group].filter((row) => row.changed)]));
  const deck = Object.fromEntries(changed.top.map(({ key, value }) => [key, value]));
  for (const list of LISTS) if (changed[list].length > 0) deck[list] = changed[list].map(({ value }) => value);
  const { stored, machine } = toStored(deck, roots);
  const live = new Set(machine.live);
  const own = {
    items: ({ value }) => {
      const id = value?.id;
      const pid = typeof id === 'string' ? machine.landingPids[id] : undefined;
      return live.has(id) || pid !== undefined ? { ...(live.has(id) && { live: true }), ...(pid !== undefined && { landingPid: pid }) } : undefined;
    },
    records: () => undefined,
    top: ({ key }) => (key === 'runs' ? (Object.keys(machine.sessions).length > 0 ? machine.sessions : undefined) : key === 'coPilots' || key === 'switches' ? machine[key] : undefined),
  };
  const text = (value) => (value === undefined ? null : JSON.stringify(value));
  return GROUPS.flatMap((group) => changed[group].map((row, i) => [group, row, text(group === TOP ? stored[row.key] : stored[group][i] ?? null), text(own[group](row))]));
}

/** What `use` gives, run while no other connection saves to `rows`; what it saves there is stored once this returns, or none of it. */
export function whileLocked(rows, use) {
  rows.db.exec('BEGIN IMMEDIATE');
  try {
    const made = use();
    rows.db.exec('COMMIT');
    return made;
  } catch (err) {
    try {
      rows.db.exec('ROLLBACK');
    } catch {
      // SQLite has rolled back by itself, as on a full disk; the first error is the one to tell.
    }
    throw err;
  }
}

/** SQLite's primary result code for a lock still held when `busy_timeout` ran out. */
const SQLITE_BUSY = 5;

/**
 * Saves `next` over `before`, the tree of these rows it was edited from (null for an empty database), and says which
 * rows that wrote, as `<list>/<key>`. All of them are stored when it returns, or none and it throws: `StaleSave` when
 * the database was saved to since `before`, or `serves()`, asked once no other can save, says the deck is no longer
 * these rows', or another connection held it past the wait; any other failure as it came.
 */
export function saveTree(rows, before, next, serves = () => true) {
  const was = knownOf(rows, before, 'a deck is saved only over a tree its own database gave');
  const parts = partsOf(next);
  const now = {};
  const gone = [];
  for (const group of GROUPS) {
    const { next: placed, gone: left } = keyed(was[group], parts[group]);
    place(placed);
    now[group] = placed;
    gone.push(...left.map((key) => [group, key]));
  }
  const puts = encoded(now, rootsIn(rows.dir));
  let { rev } = was;
  if (puts.length + gone.length > 0) {
    try {
      whileLocked(rows, () => {
        const stored = rows.last.get().rev ?? 0;
        if (stored > was.rev || !serves()) throw new StaleSave();
        rev = stored + 1;
        for (const [group, { key, pos }, body, machine] of puts) rows.put.run(group, key, pos, rev, body, machine);
        for (const [group, key] of gone) rows.put.run(group, key, 0, rev, null, null);
      });
    } catch (err) {
      if ((err.errcode & 0xff) !== SQLITE_BUSY) throw err;
      throw new StaleSave('Not saved: the deck was busy saving something else. Try again.');
    }
  }
  const kept = (group) => now[group].map(({ key, pos, value }) => ({ key, pos, value }));
  known.set(next, { mark: rows.mark, rev, items: kept('items'), records: kept('records'), top: kept(TOP) });
  return { written: [...puts.map(([group, { key }]) => `${group}/${key}`), ...gone.map(([group, key]) => `${group}/${key}`)] };
}

/** The machine state the `machine` column of the rows `found` holds, as `machine.json` spells it. */
function machineOf(found) {
  const machine = emptyMachine();
  for (const { list, id, body, machine: own } of found) {
    if (own === null) continue;
    const mine = JSON.parse(own);
    if (list === TOP) machine[id === 'runs' ? 'sessions' : id] = mine;
    else {
      const { id: name } = JSON.parse(body);
      if (mine.live) machine.live.push(name);
      if (mine.landingPid !== undefined) machine.landingPids[name] = mine.landingPid;
    }
  }
  return machine;
}

/** The machine state the database in `dir` holds, or null when there is none, or nothing in it. */
export function savedMachine(dir) {
  if (!fs.existsSync(path.join(dir, DATABASE))) return null;
  return readRows(dir, (rows) => (rows.last.get().rev === null ? null : machineOf(rows.newer.all(0))));
}

/** The stored form the rows `found` hold, only their entries in its lists. */
function storedOf(found) {
  const stored = {};
  for (const { list, id, body } of found) {
    if (body === null) continue;
    if (list === TOP) stored[id] = JSON.parse(body);
    else (stored[list] ??= []).push(JSON.parse(body));
  }
  return stored;
}

/** The whole deck behind `rows` as version 4 `deck.json` text, no machine state in it, made without a parse. */
export function textOf(rows) {
  const lists = {};
  const fields = [];
  for (const { list, id, body } of rows.newer.all(0)) {
    if (body === null) continue;
    if (list === TOP) fields.push(`${JSON.stringify(id)}: ${body}`);
    else (lists[list] ??= []).push(body);
  }
  for (const [list, bodies] of Object.entries(lists)) fields.push(`${JSON.stringify(list)}: [\n${bodies.join(',\n')}\n]`);
  return `{\n${fields.join(',\n')}\n}\n`;
}

/** The tree the rows hold, sharing every part of `tree`, one this database gave or took, that no newer row changed. */
export function loadTree(rows, tree) {
  const was = knownOf(rows, tree, 'a tree is brought up to date only from its own database');
  const found = rows.newer.all(was.rev);
  if (tree && found.length === 0) return tree;
  const filled = found.filter(({ body, machine }) => body !== null || machine !== null);
  const fresh = fromStored(storedOf(filled), machineOf(filled), rootsIn(rows.dir));
  const of = (group) => filled.filter(({ list }) => list === group);

  const deck = { ...tree };
  for (const row of found) if (row.list === TOP && !filled.includes(row)) delete deck[row.id];
  const tops = Object.fromEntries(of(TOP).map(({ id }) => [id, fresh[id]]));
  // A read's own changes to a stored thread see the whole deck's fields and only the threads that came in.
  const read = readAs({ ...deck, ...tops, items: of('items').length > 0 ? fresh.items : [] });
  const incoming = { items: read.items, records: fresh.records };
  Object.assign(deck, tops, { grantsStamped: read.grantsStamped });

  const placed = {};
  for (const list of LISTS) {
    const changed = new Set(found.filter((row) => row.list === list).map(({ id }) => id));
    placed[list] = [
      ...was[list].filter(({ key }) => !changed.has(key)),
      ...of(list).map(({ id, pos }, i) => ({ key: id, pos, value: incoming[list][i] })),
    ].sort((a, b) => a.pos - b.pos);
    if (changed.size > 0 && placed[list].length > 0) deck[list] = placed[list].map(({ value }) => value);
  }
  const next = settle(draftOf(deck));

  const topRows = new Map(was.top.map((row) => [row.key, row]));
  for (const { list, id, pos, body, machine } of found) {
    if (list !== TOP) continue;
    if (body === null && machine === null) topRows.delete(id);
    else topRows.set(id, { key: id, pos });
  }
  known.set(next, {
    mark: rows.mark,
    rev: found.reduce((most, { rev }) => Math.max(most, rev), was.rev),
    ...Object.fromEntries(LISTS.map((list) => [list, placed[list].map(({ key, pos }, i) => ({ key, pos, value: next[list][i] }))])),
    top: [...topRows.values()].map(({ key, pos }) => ({ key, pos, value: next[key] })),
  });
  return next;
}
