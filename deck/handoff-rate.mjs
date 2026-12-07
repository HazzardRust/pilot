/**
 * How often pilot hand-offs happen (handoff-rate spec 1, 5, 6): per local day, how many were posted and how each
 * ended, read from the hand-off trace alone (L3), never the deck's items. A hand-off is one `handoff` item id; its
 * day is the day of its first row. The result is built from counts and day strings only (L2), so no session id,
 * root, agent, title or body leaves this module.
 */

import fs from 'node:fs';
import path from 'node:path';

import jsonLines from './archive-kinds/json-lines.mjs';

/** The rotated file first, so a hand-off's first row is read before its later ones. */
const FILES = ['handoff-trace.jsonl.old', 'handoff-trace.jsonl'];
const DAYS = 14;

const pad = (n) => String(n).padStart(2, '0');

/** The machine's local day of an ISO time, `YYYY-MM-DD` (A7), as the deck shows its times. */
function localDay(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A4: failed if any `failed` row, else let go if any `letgo`, else completed if `resolved`, else open. */
function outcomeOf(steps) {
  if (steps.has('failed')) return 'failed';
  if (steps.has('letgo')) return 'letgo';
  if (steps.has('resolved')) return 'completed';
  return 'open';
}

const zero = () => ({ posted: 0, completed: 0, failed: 0, letgo: 0, open: 0 });

/** The rate of `rows` (trace rows in file order; nulls skipped): the newest 14 days, newest first, and the totals. */
export function rateOf(rows, { dayOf = localDay } = {}) {
  const handoffs = new Map();
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || row.kind !== 'handoff') continue;
    if (typeof row.item !== 'string' || typeof row.step !== 'string') continue;
    let handoff = handoffs.get(row.item);
    if (!handoff) {
      if (typeof row.at !== 'string' || Number.isNaN(Date.parse(row.at))) continue;
      handoff = { day: dayOf(row.at), steps: new Set() };
      handoffs.set(row.item, handoff);
    }
    handoff.steps.add(row.step);
  }
  const byDay = new Map();
  const totals = zero();
  for (const { day, steps } of handoffs.values()) {
    if (!byDay.has(day)) byDay.set(day, { day, ...zero() });
    const outcome = outcomeOf(steps);
    for (const counts of [byDay.get(day), totals]) {
      counts.posted += 1;
      counts[outcome] += 1;
    }
  }
  const days = [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)).slice(0, DAYS);
  return { days, totals };
}

/** Each file's size and mtime, `-` for one that is absent, so a change to either file is a new key. */
function keyOf(dir) {
  return FILES.map((name) => {
    try {
      const stat = fs.statSync(path.join(dir, name));
      return `${stat.size}:${stat.mtimeMs}`;
    } catch {
      return '-';
    }
  }).join('|');
}

/** The last rate per directory and the file key it was read at (L6): every `/api/view` asks, so it reads only on a change. */
const cache = new Map();

/** The rate of the trace under `dir`: the same object while both files' size and mtime hold. */
export function handoffRate(dir) {
  const key = keyOf(dir);
  const held = cache.get(dir);
  if (held && held.key === key) return held.rate;
  const rate = rateOf(FILES.flatMap((name) => jsonLines(path.join(dir, name))));
  cache.set(dir, { key, rate });
  return rate;
}
