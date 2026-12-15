/**
 * The archive page (archive-speed spec 1; L1, L3, A1): every section's heading and row count, and rows only for
 * the sections the window has open, `WINDOW` each unless Show more asked for more. Only a served row goes through
 * the credential scan, so no other row's text leaves the view worker.
 */

import { archiveKinds } from './archive.mjs';
import { localStamp } from './archive-time.mjs';
import { shownRow, withheld } from './archive-withheld.mjs';
import { daySections } from './ui/render-pages.mjs';

/** An open section's rows served unasked; Show more asks for this many more each press. */
export const WINDOW = 100;

/**
 * Whether `row` is kept by the ask's kind and search (archive-speed spec 2, L1, A3): of `kind` where one is asked,
 * and holding `needle` (lower case) in its title or a field's value as shown text, so a credential's characters
 * never match, while the word `withheld` finds a row that holds one.
 */
const kept = (kind, needle) => (row) =>
  (kind === null || row.kind === kind) &&
  (needle === '' ||
    [row.title, ...(row.fields ?? []).map((field) => field.value)].some((value) =>
      String(withheld(String(value ?? ''))).toLowerCase().includes(needle),
    ));

/** A section's rows ordered by `sort` (`date` is their own newest-first order), ascending or not; shown text only. */
const ORDER = {
  kind: (item) => String(withheld(String(item.row.kind ?? ''))),
  title: (item) => String(withheld(String(item.row.title ?? ''))).toLowerCase(),
};

function ordered(items, sort, asc) {
  if (sort === 'date') return asc ? items.toReversed() : items;
  const of = ORDER[sort];
  const keyed = items.map((item) => [of(item), item]);
  const sign = asc ? 1 : -1;
  return keyed.sort(([a], [b]) => (a < b ? -sign : a > b ? sign : 0)).map(([, item]) => item);
}

/** The asks one rows array holds sections for; past it the one asked longest ago is dropped. */
const ASKS = 16;
/** Sections by ask key, held while `archiveSource` hands back the same rows array (S3), dropped when it changes. */
let held = { rows: null, asks: new Map() };

/**
 * The sections of `rows` for `ask` (archive-speed S9): filtered, sorted and cut into days once per ask and local
 * day (a section's heading and whether it is today's turn on `now`'s date), kept for the next call with the same
 * rows array; with each open section's rows in `ask.sort` order, ordered on first serve and kept beside it.
 */
function sectionsFor(ask, rows, now) {
  const needle = ask.q.trim().toLowerCase();
  const day = new Date(now);
  const key = JSON.stringify([ask.kind, needle, ask.sort, ask.asc, day.getFullYear(), day.getMonth(), day.getDate()]);
  if (held.rows !== rows) held = { rows, asks: new Map() };
  const hit = held.asks.get(key);
  if (hit) {
    // Moved to the newest end, so the ask dropped past `ASKS` is the one asked longest ago.
    held.asks.delete(key);
    held.asks.set(key, hit);
    return hit;
  }
  const matching = ask.kind === null && needle === '' ? rows : rows.filter(kept(ask.kind, needle));
  // Newest first before `daySections` sorts each section the same way: its comparator parses both stamps per
  // comparison, about 400 ms over 35k rows in any other order, and an ordered run costs it one pass.
  const newest = matching
    .map((row) => ({ postedAt: row.at, row, ms: Date.parse(row.at) || 0 }))
    .sort((a, b) => b.ms - a.ms);
  const byDate = daySections(newest, now);
  const entry = { sections: ask.sort === 'date' && ask.asc ? byDate.toReversed() : byDate, orders: new Map() };
  if (held.asks.size >= ASKS) held.asks.delete(held.asks.keys().next().value);
  held.asks.set(key, entry);
  return entry;
}

/**
 * `rows` (unscanned) as the archive page for `ask`: the rows `ask.kind` and `ask.q` keep, over every row, cut into
 * the sections `daySections` makes, newest first (oldest first for an ascending date sort), each with its key,
 * heading and count of matches, its rows ordered by `ask.sort`; an open one (in `ask.open`, or today's when
 * `ask.open` is empty) with its first `ask.more[key]` (else `WINDOW`) rows as shown text and `more`, how many it
 * holds past them.
 */
export function archivePage(ask, rows, now = Date.now()) {
  const { sections, orders } = sectionsFor(ask, rows, now);
  const open = new Set(ask.open.length ? ask.open : sections.filter((section) => section.open).map(({ key }) => key));
  const inOrder = (key, items) => {
    if (!orders.has(key)) orders.set(key, ordered(items, ask.sort, ask.asc));
    return orders.get(key);
  };
  const days = sections.map(({ key, label, items }) => {
    // Only an open section is ordered: a closed one serves no row, and its count does not depend on the order.
    const served = open.has(key) ? inOrder(key, items).slice(0, ask.more[key] ?? WINDOW) : [];
    return {
      key,
      heading: label,
      open: open.has(key),
      count: items.length,
      rows: served.map(({ row }) => {
        const shown = shownRow(row);
        return { ...shown, when: localStamp(shown.at).slice(11) };
      }),
      more: items.length - served.length,
    };
  });
  return { kinds: archiveKinds().map(({ kind, label }) => ({ kind, label })), days };
}
