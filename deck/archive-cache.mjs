/**
 * The archive's rows held between opens (archive-speed spec 6; L2, L6): module state in the one view worker, so it
 * dies with it, and the only process that reads the archive. Each kind's rows are held under its files' signature
 * (name, size, mtime and file id of every store file its `files` names) and rebuilt only when that moves. The four
 * item kinds, which read `deck.json` and the month files, are held per file: a month file's rows until it moves,
 * the live store's rows until `deck.json` does. Nothing here writes to the store.
 */

import fs from 'node:fs';
import path from 'node:path';

import { liveDeck, shownKinds, unionOnce } from './archive.mjs';
import { isOpen } from './items.mjs';
import { isMonthFile, monthItems } from './store-archive.mjs';

const LIVE = 'deck.json';
const MONTHS = 'deck.archive-*.json';
/** Store directories held at once: the worker reads one; a test process reads many and drops the oldest. */
const MOST_DIRS = 4;

const stores = new Map();

const settledOf = (items) => items.filter((item) => !isOpen(item));
const segmentPattern = (segment) => new RegExp(`^${segment.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*')}$`, 'i');

/** `readdirSync` of a store-relative directory, asked once per call; [] where it cannot be listed. */
function lister(dir) {
  const listed = new Map();
  return (rel) => {
    if (!listed.has(rel)) {
      let entries;
      try {
        entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
      } catch {
        entries = [];
      }
      listed.set(rel, entries);
    }
    return listed.get(rel);
  };
}

/** Every store file one of `patterns` names, one `name size mtime id` line each, sorted: what its rows are held by. */
function signature(dir, patterns, list) {
  const found = new Set();
  const walk = ([segment, ...rest], rel) => {
    const pattern = segmentPattern(segment);
    for (const entry of list(rel)) {
      if (!pattern.test(entry.name)) continue;
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (rest.length > 0) {
        if (entry.isDirectory()) walk(rest, name);
        continue;
      }
      const stat = fs.statSync(path.join(dir, name), { throwIfNoEntry: false });
      if (stat?.isFile()) found.add(`${name}\t${stat.size}\t${stat.mtimeMs}\t${stat.ino}`);
    }
  };
  for (const pattern of patterns) walk(pattern.split('/'), '');
  return [...found].sort().join('\n');
}

/** A parsed set of items, live or one month's: its settled ones and its ids, and each item kind's rows built from it. */
function heldItems(sig, deck, items) {
  const once = unionOnce(items, []);
  return { sig, deck, items, settled: settledOf(once), ids: new Set(once.map((item) => item.id)), rows: new Map() };
}

function heldStore(dir) {
  let held = stores.get(dir);
  if (held) {
    stores.delete(dir); // re-inserted below, so the map's first key is the least recently read
  } else {
    held = { live: null, months: new Map(), kinds: new Map(), result: null };
  }
  stores.set(dir, held);
  while (stores.size > MOST_DIRS) stores.delete(stores.keys().next().value);
  return held;
}

/** An item kind's rows from one held part: the live store's or one month file's alone. */
function partRows(kind, part, dir, live) {
  if (!part.rows.has(kind.kind)) {
    const source = live
      ? { dir, deck: part.deck, months: [], settled: part.settled }
      : { dir, deck: { items: [] }, months: part.items, settled: part.settled };
    part.rows.set(kind.kind, kind.rowsOf(source));
  }
  return part.rows.get(kind.kind);
}

/**
 * Every kind's rows from the store at `dir`, each row its id's first in `byId`, and every stored item (deck.json's,
 * then each month file's, newest first, one per id): the same rows `rowsOf` would build today, held between calls.
 */
export function archiveSource(dir) {
  const held = heldStore(dir);
  const list = lister(dir);

  const liveSig = signature(dir, [LIVE], list);
  if (held.live?.sig !== liveSig) {
    const deck = liveDeck(dir);
    held.live = heldItems(liveSig, deck, deck.items ?? []);
  }
  const names = list('').filter((entry) => entry.isFile() && isMonthFile(entry.name)).map((entry) => entry.name).sort().reverse();
  const months = names.map((name) => {
    const sig = signature(dir, [name], list);
    if (held.months.get(name)?.sig !== sig) held.months.set(name, heldItems(sig, null, monthItems(path.join(dir, name))));
    return held.months.get(name);
  });
  for (const name of held.months.keys()) if (!names.includes(name)) held.months.delete(name);

  const kinds = shownKinds();
  const kindSigs = kinds.map((kind) => (kind.files.includes(MONTHS) ? '' : signature(dir, kind.files, list)));
  const sig = [liveSig, ...months.map((month) => month.sig), ...kindSigs, kinds.map((kind) => kind.kind)].join('\0');
  if (held.result?.sig === sig) return held.result.value;

  let items = null;
  const allItems = () => (items ??= unionOnce(held.live.items, months.flatMap((month) => month.items)));
  // Built only when a kind outside the four item kinds asks for the deck or the items.
  const whole = {
    dir,
    get deck() {
      return held.live.deck;
    },
    get months() {
      return months.flatMap((month) => month.items);
    },
    get settled() {
      return settledOf(allItems());
    },
  };

  const rows = kinds.flatMap((kind, index) => {
    if (kind.files.includes(MONTHS)) {
      const seen = new Set(held.live.ids);
      const out = [...partRows(kind, held.live, dir, true)];
      for (const month of months) {
        for (const row of partRows(kind, month, dir, false)) if (!seen.has(row.id)) out.push(row);
        for (const id of month.ids) seen.add(id);
      }
      return out;
    }
    const was = held.kinds.get(kind.kind);
    if (was?.sig === kindSigs[index]) return was.rows;
    const built = kind.rowsOf(whole);
    held.kinds.set(kind.kind, { sig: kindSigs[index], rows: built });
    return built;
  });

  const byId = new Map();
  for (const row of rows) if (typeof row.id === 'string' && !byId.has(row.id)) byId.set(row.id, row);
  const value = { rows: Object.freeze(rows), byId, items: allItems() };
  held.result = { sig, value };
  return value;
}
