/**
 * How often hand-offs happen (handoff-rate spec 1, 2, 5, 6), read from the hand-off trace alone (L3), never the
 * deck's items. Per local day: how many pilot hand-offs were posted and how each ended, and how many crew
 * hand-offs; per ticket: its crew hand-offs. A pilot hand-off is one `handoff` item id and a crew hand-off one
 * posted `crew-handoff` item id; the day is the day of its first row. The result is built from counts, day strings
 * and item ids only (L2), so no session id, root, agent, title or body leaves this module.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import jsonLines from './archive-kinds/json-lines.mjs';

/** The rotated file first, so a hand-off's first row is read before its later ones. */
const FILES = ['handoff-trace.jsonl.old', 'handoff-trace.jsonl'];
const DAYS = 14;
const HANDOFFS = 30;

// The guard owns the mark (handoff-over-mark L3): asked, never copied into deck/.
const { marksFor } = createRequire(import.meta.url)('../hooks/context-size-guard.js');

/** A hand-off made under the advisory mark is early (spec 4). */
const underAdvisory = (tokens) => tokens < marksFor(null).advisory;

/** A posted row's token figure, or null when it holds none a count can be. */
const tokensOf = (row) => (Number.isSafeInteger(row.tokens) && row.tokens >= 0 ? row.tokens : null);

const pad = (n) => String(n).padStart(2, '0');

/** The machine's local day of an ISO time, `YYYY-MM-DD` (A7), as the deck shows its times. */
function localDay(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A listed hand-off's local time, `MM-DD HH:MM`, cut as its day is (A7), so a row names when it was posted. */
function localWhen(iso) {
  const d = new Date(iso);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A4: failed if any `failed` row, else let go if any `letgo`, else completed if `resolved`, else open. */
function outcomeOf(steps) {
  if (steps.has('failed')) return 'failed';
  if (steps.has('letgo')) return 'letgo';
  if (steps.has('resolved')) return 'completed';
  return 'open';
}

const zero = () => ({ posted: 0, completed: 0, failed: 0, letgo: 0, open: 0 });

/** A ticket id as the deck mints it: only an item id leaves the module (spec 5), never a free string. */
const ITEM_ID = /^itm_\w+$/;

/** The rate of `rows` (trace rows in file order; nulls skipped): the newest 14 days, newest first, and the totals. */
export function rateOf(rows, { dayOf = localDay, whenOf = localWhen } = {}) {
  const handoffs = new Map();
  const crews = new Map();
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || typeof row.item !== 'string' || typeof row.step !== 'string') continue;
    if (row.kind === 'crew-handoff') {
      // A crew hand-off is one posted item; its ticket, when it has one, is on the `posted` row (A5). Rows with no item are not hand-offs.
      if (row.step !== 'posted' || crews.has(row.item)) continue;
      if (typeof row.at !== 'string' || Number.isNaN(Date.parse(row.at))) continue;
      const ticket = typeof row.ticket === 'string' && ITEM_ID.test(row.ticket) ? row.ticket : null;
      crews.set(row.item, { day: dayOf(row.at), at: row.at, ticket, tokens: tokensOf(row) });
      continue;
    }
    if (row.kind !== 'handoff') continue;
    let handoff = handoffs.get(row.item);
    if (!handoff) {
      if (typeof row.at !== 'string' || Number.isNaN(Date.parse(row.at))) continue;
      handoff = { day: dayOf(row.at), at: row.at, steps: new Set(), tokens: null };
      handoffs.set(row.item, handoff);
    }
    if (row.step === 'posted' && !handoff.steps.has('posted')) handoff.tokens = tokensOf(row);
    handoff.steps.add(row.step);
  }
  const byDay = new Map();
  const dayOfCounts = (day) => {
    if (!byDay.has(day)) byDay.set(day, { day, ...zero(), crew: 0 });
    return byDay.get(day);
  };
  const totals = { ...zero(), crew: 0 };
  for (const { day, steps } of handoffs.values()) {
    const outcome = outcomeOf(steps);
    for (const counts of [dayOfCounts(day), totals]) {
      counts.posted += 1;
      counts[outcome] += 1;
    }
  }
  const perTicket = new Map();
  for (const { day, ticket } of crews.values()) {
    dayOfCounts(day).crew += 1;
    totals.crew += 1;
    // Only an item id is a ticket row (spec 5); a crew hand-off posted with none still counts in its day.
    if (ticket !== null) perTicket.set(ticket, (perTicket.get(ticket) ?? 0) + 1);
  }
  const tickets = [...perTicket].map(([ticket, crew]) => ({ ticket, crew }))
    .sort((a, b) => b.crew - a.crew || (a.ticket < b.ticket ? -1 : 1));
  const days = [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)).slice(0, DAYS);
  // Only an item id names a row (spec 5): a trace row whose `item` is any other string is counted above but not listed.
  const listed = [
    ...[...handoffs].map(([id, h]) => ({ id, kind: 'pilot', at: h.at, outcome: outcomeOf(h.steps), tokens: h.tokens })),
    ...[...crews].map(([id, c]) => ({ id, kind: 'crew', at: c.at, outcome: null, tokens: c.tokens })),
  ].filter((h) => ITEM_ID.test(h.id))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, HANDOFFS)
    .map((h) => ({ ...h, when: whenOf(h.at), early: h.tokens !== null && underAdvisory(h.tokens) }));
  return { days, totals, tickets, handoffs: listed };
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
