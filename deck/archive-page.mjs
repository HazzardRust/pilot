/**
 * The archive page (archive-speed spec 1; L1, L3, A1): every section's heading and row count, and rows only for
 * the sections the window has open, `WINDOW` each unless Show more asked for more. Only a served row goes through
 * the credential scan, so no other row's text leaves the view worker.
 */

import { archiveKinds } from './archive.mjs';
import { localStamp } from './archive-time.mjs';
import { shownRow } from './archive-withheld.mjs';
import { daySections } from './ui/render-pages.mjs';

/** An open section's rows served unasked; Show more asks for this many more each press. */
export const WINDOW = 100;

/**
 * `rows` (unscanned) as the archive page for `ask`: every section `daySections` makes of them, newest first, each
 * with its key, heading and count; an open one (in `ask.open`, or today's when `ask.open` is empty) with its newest
 * `ask.more[key]` (else `WINDOW`) rows as shown text and `more`, how many it holds past them.
 */
export function archivePage(ask, rows, now = Date.now()) {
  // Newest first before `daySections` sorts each section the same way: its comparator parses both stamps per
  // comparison, about 400 ms over 35k rows in any other order, and an ordered run costs it one pass.
  const newest = rows.map((row) => ({ postedAt: row.at, row, ms: Date.parse(row.at) || 0 })).sort((a, b) => b.ms - a.ms);
  const sections = daySections(newest, now);
  const open = new Set(ask.open.length ? ask.open : sections.filter((section) => section.open).map(({ key }) => key));
  const days = sections.map(({ key, label, items }) => {
    const served = open.has(key) ? items.slice(0, ask.more[key] ?? WINDOW) : [];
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
