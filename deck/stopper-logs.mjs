/**
 * The log stopper kinds C4-C8 (stoppers-recount S5, L3): `readLogs` reads each log in the store dir once with its
 * rotation, so an event that moved to `.old` still counts once; each kind is a pure function of that read in
 * `sources.logs` and gives one event time apiece. A kind reads only times, verdicts,
 * agents, minutes and ids off a line; no log text leaves this module. Nothing here writes or rotates a log.
 */

import fs from 'node:fs';
import path from 'node:path';

import { REASON } from '../hooks/lib/wrapper-log.js';

const MINUTE = 60_000;
const GAP = 10 * MINUTE;

/** `value` as epoch ms: a number as it is, an ISO string parsed, anything else null. */
export const time = (value) => {
  const at = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : null;
};

/** The id of the ticket or agent a span is merged under. */
const idOf = (value) => (typeof value === 'string' ? value : '');

/**
 * `{ rows, skipped }` for the live file `name` in `dir` and its optional rotation `name.old` (read first), or null
 * when neither exists. `parse(line)` gives a row with its `at`, or null for a line that cannot be read.
 */
function readLog(dir, name, rotated, parse) {
  const files = (rotated ? [`${name}.old`, name] : [name]).flatMap((file) => {
    try {
      return [fs.readFileSync(path.join(dir, file), 'utf8')];
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  });
  const found = files.length === 0 ? null : { rows: [], skipped: 0 };
  for (const text of files) {
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      const row = parse(line);
      if (row === null) found.skipped += 1;
      else if (row !== undefined) found.rows.push(row);
    }
  }
  return found;
}

/** A JSON-lines row whose `field` is a time; a line that is not an object with one is unreadable. */
const jsonRow = (field) => (line) => {
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    return null;
  }
  const at = row !== null && typeof row === 'object' ? time(row[field]) : null;
  return at === null ? null : { ...row, at };
};

/** A wrapper.log line: undefined for a continuation line (no leading year), null for a stamp that does not parse. */
const wrapperRow = (line) => {
  if (!/^\d{4}-/.test(line)) return undefined;
  const at = time(line.slice(0, 24));
  return at === null ? null : { at, line };
};

/** The read of `file` in `sources.logs`; null when it is missing or the logs were not read. */
const logOf = (sources, file) => sources.logs?.[file] ?? null;

/**
 * The ledger's gap rule: a row after a previous row of the same agent within 10 min carries that gap as minutes.
 * `reasonOf(row)`, when given, is the event's `reason`; it must return one of this module's fixed codes.
 */
function withGaps(rows, agentOf, reasonOf) {
  const previous = new Map();
  return [...rows].sort((a, b) => a.at - b.at).map((row) => {
    const agent = agentOf(row);
    const gap = row.at - previous.get(agent);
    const follows = previous.has(agent) && gap <= GAP;
    previous.set(agent, row.at);
    const event = { at: row.at, minutes: follows ? gap / MINUTE : 0 };
    return reasonOf ? { ...event, reason: reasonOf(row) } : event;
  });
}

/** C4 and C8 read classifier.log by verdict; `when` is the event time. */
const verdictKind = (id, label, wanted) => ({
  id,
  label,
  events(sources) {
    const log = logOf(sources, 'classifier.log');
    if (log === null) return { missing: 'classifier.log' };
    return withGaps(log.rows.filter((row) => row.verdict === wanted), (row) => idOf(row.agent));
  },
});

const C4 = verdictKind('C4', 'classifier gave no verdict', 'no-verdict');

/** C5: a red run of a gate past the implementer, by the test ledger's own `minutes`, at its `at`. */
const C5 = {
  id: 'C5',
  label: 'red gate past the implementer',
  events(sources) {
    const log = logOf(sources, 'tests/ledger.jsonl');
    if (log === null) return { missing: 'tests/ledger.jsonl' };
    return log.rows
      .filter((row) => ['integrate', 'land', 'lander', 'qa', 'sync'].includes(row.where) && row.exit !== 0)
      .map((row) => ({ at: row.at, minutes: Number.isFinite(row.minutes) ? row.minutes : 0 }));
  },
};

/**
 * C6: a hand-off that failed or was let go; it waits from the trace row to its item's `resolvedAt`, 0 when that is
 * not by `to`. The item comes from the store union, where a resolved one lives in a month archive. Each event is
 * grouped by its step and carries the row's `reason` if it passes the writer's own `REASON`, else `unrecorded` (L4, L6).
 */
const C6 = {
  id: 'C6',
  label: 'hand-off failed or let go',
  events(sources, { to }) {
    const log = logOf(sources, 'handoff-trace.jsonl');
    if (log === null) return { missing: 'handoff-trace.jsonl' };
    const byId = new Map(sources.items.map((item) => [item?.id, item]));
    return log.rows
      .filter((row) => row.step === 'failed' || row.step === 'letgo')
      .map((row) => {
        const resolved = time(byId.get(row.item)?.resolvedAt);
        const waited = resolved !== null && resolved <= to && resolved >= row.at;
        const reason = typeof row.reason === 'string' && REASON.test(row.reason) ? row.reason : 'unrecorded';
        return { at: row.at, minutes: waited ? (resolved - row.at) / MINUTE : 0, key: idOf(row.item), span: [row.at, waited ? resolved : row.at], group: row.step, reason };
      });
  },
};

/** A refusal at most this long before a `deck started` trace row raced the deck's boot (L3, inclusive). */
export const BOOT_WINDOW_MS = 5000;

/**
 * C7's reason for one wrapper.log line, always a literal from this function, never the line's text (L5, ADR 0253):
 * a refusal reads `deck starting` within the boot window before a deck start (the trace's first row may be that
 * start), else `unrecorded` before the trace's first row or with no trace, else `deck refused`, whatever else the
 * line names; a `TimeoutError` reads `deck timeout`; anything else `deck error`.
 */
function deckReason(line, at, trace) {
  if (/ECONNREFUSED/.test(line)) {
    if (trace.starts.some((start) => start >= at && start - at <= BOOT_WINDOW_MS)) return 'deck starting';
    return trace.first === null || at < trace.first ? 'unrecorded' : 'deck refused';
  }
  if (/TimeoutError/.test(line)) return 'deck timeout';
  return 'deck error';
}

/** The trace's first row time and its `deck started` times, from `handoff-trace.jsonl` and its rotation. */
function traceStarts(sources) {
  const rows = logOf(sources, 'handoff-trace.jsonl')?.rows ?? [];
  return {
    first: rows.reduce((min, row) => (min === null || row.at < min ? row.at : min), null),
    starts: rows.filter((row) => row.step === 'deck started').map((row) => row.at),
  };
}

/** C7: the deck did not answer a hand-off read, by the line's stamp; gaps are the log's own; each carries a reason. */
const C7 = {
  id: 'C7',
  label: 'deck not answering a hand-off read',
  events(sources) {
    const log = logOf(sources, 'wrapper.log');
    if (log === null) return { missing: 'wrapper.log' };
    const trace = traceStarts(sources);
    const rows = log.rows.filter((row) => /deck did not answer|deck read failed|ECONNREFUSED/.test(row.line));
    return withGaps(rows, () => '', (row) => deckReason(row.line, row.at, trace));
  },
};

const C8 = verdictKind('C8', 'auto mode refused a call', 'refused');

export const LOG_KINDS = [C4, C5, C6, C7, C8];

/** The logs the kinds read, each with its rotation and line parser. */
const LOGS = [
  { file: 'classifier.log', rotated: false, parse: jsonRow('when') },
  { file: 'tests/ledger.jsonl', rotated: false, parse: jsonRow('at') },
  { file: 'handoff-trace.jsonl', rotated: true, parse: jsonRow('at') },
  { file: 'wrapper.log', rotated: true, parse: wrapperRow },
];

/** Every log in `dir` read once, by file name: `{ rows, skipped }`, or null for a missing one. */
export const readLogs = (dir) => Object.fromEntries(LOGS.map(({ file, rotated, parse }) => [file, readLog(dir, file, rotated, parse)]));

/** Lines the logs in `sources.logs` could not read, each file once. */
export const skippedLines = ({ logs }) => Object.values(logs).reduce((sum, log) => sum + (log?.skipped ?? 0), 0);
