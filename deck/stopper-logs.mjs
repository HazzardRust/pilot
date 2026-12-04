/**
 * The log stopper kinds C4-C8 (stoppers-recount S5, L3): each reads a log in the store dir with its rotation, so an
 * event that moved to `.old` still counts once, and gives one event time apiece. A kind reads only times, verdicts,
 * agents, minutes and ids off a line; no log text leaves this module. Nothing here writes or rotates a log.
 */

import fs from 'node:fs';
import path from 'node:path';

const MINUTE = 60_000;
const GAP = 10 * MINUTE;

/** `value` as epoch ms: a number as it is, an ISO string parsed, anything else null. */
const time = (value) => {
  const at = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : null;
};

/** The id of the ticket or agent a span is merged under. */
const idOf = (value) => (typeof value === 'string' ? value : '');

/** One read per file per `sources`, shared by the kinds that read it, so a torn line is counted once. */
const reads = new WeakMap();

/**
 * `{ rows, skipped }` for the live file `name` and its optional rotation `name.old` (read first), or null when
 * neither exists. `parse(line)` gives a row with its `at`, or null for a line that cannot be read.
 */
function readLog(sources, name, rotated, parse) {
  const memo = reads.get(sources) ?? new Map();
  reads.set(sources, memo);
  if (memo.has(name)) return memo.get(name);
  const files = (rotated ? [`${name}.old`, name] : [name]).flatMap((file) => {
    try {
      return [fs.readFileSync(path.join(sources.dir, file), 'utf8')];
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
  memo.set(name, found);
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

/** The ledger's gap rule: a row after a previous row of the same agent within 10 min carries that gap as minutes. */
function withGaps(rows, agentOf) {
  const previous = new Map();
  return [...rows].sort((a, b) => a.at - b.at).map((row) => {
    const agent = agentOf(row);
    const gap = row.at - previous.get(agent);
    previous.set(agent, row.at);
    return { at: row.at, minutes: gap <= GAP ? gap / MINUTE : 0 };
  });
}

/** C4 and C8 read classifier.log by verdict; `when` is the event time. */
const verdictKind = (id, label, wanted) => ({
  id,
  label,
  events(sources) {
    const log = readLog(sources, 'classifier.log', false, jsonRow('when'));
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
    const log = readLog(sources, path.join('tests', 'ledger.jsonl'), false, jsonRow('at'));
    if (log === null) return { missing: 'tests/ledger.jsonl' };
    return log.rows
      .filter((row) => ['integrate', 'land', 'lander', 'qa', 'sync'].includes(row.where) && row.exit !== 0)
      .map((row) => ({ at: row.at, minutes: Number.isFinite(row.minutes) ? row.minutes : 0 }));
  },
};

/**
 * C6: a hand-off that failed or was let go; it waits from the trace row to its item's `resolvedAt`, 0 when that is
 * not by `to`. The item comes from the store union, where a resolved one lives in a month archive.
 */
const C6 = {
  id: 'C6',
  label: 'hand-off failed or let go',
  events(sources, { to }) {
    const log = readLog(sources, 'handoff-trace.jsonl', true, jsonRow('at'));
    if (log === null) return { missing: 'handoff-trace.jsonl' };
    const byId = new Map(sources.items.map((item) => [item?.id, item]));
    return log.rows
      .filter((row) => row.step === 'failed' || row.step === 'letgo')
      .map((row) => {
        const resolved = time(byId.get(row.item)?.resolvedAt);
        const waited = resolved !== null && resolved <= to && resolved >= row.at;
        return { at: row.at, minutes: waited ? (resolved - row.at) / MINUTE : 0, key: idOf(row.item), span: [row.at, waited ? resolved : row.at] };
      });
  },
};

/** C7: the deck did not answer a hand-off read, by the line's stamp; gaps are the log's own. */
const C7 = {
  id: 'C7',
  label: 'deck not answering a hand-off read',
  events(sources) {
    const log = readLog(sources, 'wrapper.log', true, wrapperRow);
    if (log === null) return { missing: 'wrapper.log' };
    return withGaps(log.rows.filter((row) => /deck did not answer|deck read failed|ECONNREFUSED/.test(row.line)), () => '');
  },
};

const C8 = verdictKind('C8', 'auto mode refused a call', 'refused');

export const LOG_KINDS = [C4, C5, C6, C7, C8];

/** Lines the log kinds could not read, each file once; 0 when no log was read. */
export function skippedLines(sources) {
  return [...(reads.get(sources)?.values() ?? [])].reduce((sum, log) => sum + (log?.skipped ?? 0), 0);
}
