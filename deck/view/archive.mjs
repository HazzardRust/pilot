/**
 * The archive region (archive-page L6, L11; archive-speed L3, L5): on `screen=archive` the archive page for the
 * window's ask, every section's heading and count with rows for its open ones (`archivePage`); on every other
 * screen, and beside a row's detail, `{}`. The rows are `unscannedRows`' own, read off disk and never through the
 * view's `readDeck` (L3), and scanned only where served.
 */
import { isMainThread } from 'node:worker_threads';

import { archivePage } from '../archive-page.mjs';
import { unscannedRows } from '../archive.mjs';
import { warmWithheld } from '../archive-withheld.mjs';

const SORTS = new Set(['date', 'kind', 'title']);
/** The most rows one section may ask for: a bad `more` is bounded rather than serving every row. */
const MOST = 100_000;

/**
 * The route's query params (`Object.fromEntries` of the URL's, every value a string) as an `ArchiveAsk`: `open`
 * as comma-separated section keys, `more` as `key:n` pairs, `asc` as `1`. A value that cannot be read falls back
 * to its default.
 */
export function archiveAsk(params = {}) {
  const text = (value) => (typeof value === 'string' ? value : '');
  const more = Object.create(null);
  for (const pair of text(params.more).split(',')) {
    const at = pair.lastIndexOf(':');
    const n = Number(pair.slice(at + 1));
    if (at > 0 && Number.isInteger(n) && n > 0) more[pair.slice(0, at)] = Math.min(n, MOST);
  }
  return {
    open: text(params.open).split(',').filter(Boolean),
    more,
    q: text(params.q),
    kind: text(params.kind) || null,
    sort: SORTS.has(params.sort) ? params.sort : 'date',
    asc: params.asc === '1',
  };
}

export function archiveView(query = {}, now = Date.now()) {
  // With a row's `id` the detail draws instead of the list (F2), so the list is not built.
  if (query.screen !== 'archive' || query.id) return {};
  const start = performance.now();
  const rows = unscannedRows();
  const page = archivePage(archiveAsk(query.archive), rows, now);
  // Rune's speed log reads it (archive-speed spec 7): how long this build took, scan and sort included, not the warm below.
  const buildMs = Math.round(performance.now() - start);
  // The memo warms in the view worker's idle time once the page is served (A4); a main-thread caller, a script
  // or a test, is not held open by it.
  if (!isMainThread) warmWithheld(rows).catch((err) => console.error('pilot deck: archive memo not warmed:', err));
  return { ...page, buildMs };
}

export default ({ query }) => archiveView(query);
