/**
 * `pilot stoppers --from <iso> --to <iso>`: the stopper ledger recounted over the store union (stoppers-recount
 * L1, L2, L5). It reads deck.json and the month archives through `storeItems`, never `readDeck`, `listItems` or a
 * store writer, so it writes nothing; and it prints numbers and its own labels only, never an item's text.
 */

import fs from 'node:fs';
import path from 'node:path';

import { storeItems } from './archive.mjs';
import { ledgerRows } from './stopper-kinds.mjs';
import { readLogs, skippedLines } from './stopper-logs.mjs';
import { blockingReplay, replayLines } from './stoppers-blocking.mjs';
import { readDeckFile } from './store-recovery.mjs';

const USAGE = 'usage: pilot stoppers --from <iso> --to <iso> [--blocking]   (ISO 8601 with a time and a zone, --from before --to)\n';

/** The flag that adds the blocking replay's `Blocked` and `decision` lines after the kind lines (S3, spec 3). */
const BLOCKING = '--blocking';

/** A full ISO 8601 date-time with a zone, so a bare date or a local time is never read in the machine's zone. */
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** The window `argv` names, or null on any usage error: both flags once each, nothing else, from before to. */
function parseWindow(argv) {
  const seen = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if ((flag !== '--from' && flag !== '--to') || flag in seen || typeof value !== 'string' || !ISO.test(value)) return null;
    seen[flag] = Date.parse(value);
  }
  const from = seen['--from'];
  const to = seen['--to'];
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) return null;
  return { from, to };
}

/** One kind's line: `C1 <count> <minutes> <union|-> <last24> <label>`, or `C4 missing <file> <label>`. */
const kindLine = (row) => (row.missing !== undefined
  ? `${row.id} missing ${row.missing} ${row.label}`
  : `${row.id} ${row.count} ${row.minutes} ${row.union ?? '-'} ${row.last24} ${row.label}`);

/**
 * A kind's reason line under its kind line, or null when the row has no `reasons`: `C7 reasons deck timeout 12,
 * unrecorded 11`, or by group, `C6 reasons letgo 5 (idle 5); failed 3 (...)`. The codes are the kinds' fixed labels.
 */
export function reasonLine(row) {
  if (!Array.isArray(row.reasons) || row.reasons.length === 0) return null;
  const tally = (by) => by.map(({ reason, count }) => `${reason} ${count}`).join(', ');
  const groups = row.reasons.map(({ group, count, by }) => (group === null ? tally(by) : `${group} ${count} (${tally(by)})`));
  return `${row.id} reasons ${groups.join('; ')}`;
}

/** `pilot stoppers` over the store in `dir`: exit 0, 2 on a usage error, 1 when deck.json is missing or unreadable. */
export function main(argv, { dir, out, err }) {
  const blocking = argv.filter((arg) => arg === BLOCKING).length;
  const window = blocking > 1 ? null : parseWindow(argv.filter((arg) => arg !== BLOCKING));
  if (!window) {
    err.write(USAGE);
    return 2;
  }
  const raw = readDeckFile(path.join(dir, 'deck.json'));
  if (raw === null) {
    err.write(`${fs.existsSync(path.join(dir, 'deck.json')) ? 'unreadable' : 'missing'} deck.json in ${dir}\n`);
    return 1;
  }
  const records = JSON.parse(raw).records;
  const sources = { items: storeItems(dir), records: Array.isArray(records) ? records : [], logs: readLogs(dir) };
  const rows = ledgerRows(sources, window);
  const skipped = skippedLines(sources);
  const lines = [
    `stoppers ${new Date(window.from).toISOString()} .. ${new Date(window.to).toISOString()}: kind count minutes union last24h label`,
    ...rows.flatMap((row) => [kindLine(row), reasonLine(row)].filter((line) => line !== null)),
    ...(blocking ? replayLines(blockingReplay(sources.items, window)) : []),
    ...(skipped > 0 ? [`skipped ${skipped} unreadable lines`] : []),
  ];
  out.write(`${lines.join('\n')}\n`);
  return 0;
}
