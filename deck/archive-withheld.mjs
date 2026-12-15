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
