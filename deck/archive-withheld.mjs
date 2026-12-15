/**
 * Shown text (archive-speed L1): a row's strings after the credential scan, the only text that leaves the view
 * worker. The scan's answer is kept by string value, so a string the page serves again is not scanned again; the
 * memo lives as long as the worker (L6) and is dropped whole past `MEMO_LIMIT` entries.
 */

import { WITHHELD } from './classifier-log.mjs';
import { findCredential } from './credential.mjs';

const MEMO_LIMIT = 500_000;
const memo = new Map();

/** `value` itself, or `WITHHELD` where it is a string holding a credential. */
export function withheld(value) {
  if (typeof value !== 'string') return value;
  let shown = memo.get(value);
  if (shown === undefined) {
    if (memo.size >= MEMO_LIMIT) memo.clear();
    shown = findCredential(value) ? WITHHELD : value;
    memo.set(value, shown);
  }
  return shown;
}

/** How long one warming chunk may hold the worker before it yields (A4). */
const CHUNK_MS = 20;

/** The rows asked to be warmed while a warm runs, the latest ask's alone; and the warm running, if any. */
let pending = null;
let running = null;
/** The last rows warmed to the end: the source hands back the same array until a file moves, so it is not walked again. */
let warmed = null;

/** Every string `withheld` would be asked about for `row`, as `shownRow` and search ask. */
function* stringsOf(row) {
  yield row.kind;
  yield row.id;
  yield row.at ?? null;
  yield String(row.title ?? '');
  for (const field of row.fields ?? []) {
    yield String(field?.label ?? '');
    yield String(field?.value ?? '');
  }
}

async function warm() {
  // `running` is assigned before the first string is scanned, and cleared in the same turn as the last check of
  // `pending`, so no call can join a warm that has already finished.
  await null;
  try {
    while (pending) {
      const rows = pending;
      pending = null;
      let started = performance.now();
      for (const row of rows) {
        for (const value of stringsOf(row)) withheld(value);
        if (performance.now() - started >= CHUNK_MS) {
          await new Promise((resolve) => setImmediate(resolve));
          started = performance.now();
        }
      }
      warmed = rows;
    }
  } finally {
    // A warm that threw rejects its callers, and the next call starts afresh.
    running = null;
  }
}

/**
 * Fills the memo with every string of `rows` in chunks of at most `CHUNK_MS`, yielding to the worker's next job
 * between them (A4), so the first search after a page finds its strings scanned. Resolves when every string is
 * memoised; a call while a warm runs joins it, and its rows replace any still waiting, to be warmed after the ones
 * in hand. The array last warmed to its end returns at once.
 */
export function warmWithheld(rows) {
  if (rows === warmed) return running ?? Promise.resolve();
  pending = rows;
  running ??= warm();
  return running;
}

/** One row as text (null as ''), every string through `withheld`; a field's `markdown` flag (spec 6) is kept. */
export const shownRow = (row) => ({
  kind: withheld(row.kind),
  id: withheld(row.id),
  at: withheld(row.at ?? null),
  title: withheld(String(row.title ?? '')),
  fields: (row.fields ?? []).map((field) => ({
    label: withheld(String(field.label ?? '')),
    value: withheld(String(field.value ?? '')),
    ...(field.markdown === true && { markdown: true }),
  })),
});
