/**
 * `pilot speed`: reads the speed log Rune writes, one row per press (rune-polish spec 3, S3's `Row`), and
 * summarises where a press spends its time as nearest-rank percentiles. Only numbers leave a row: the
 * `action` a row names is never printed, and a value that is not a finite number counts as missing.
 */

import fs from 'node:fs';
import path from 'node:path';

/** Rune's log and its one rotation (deck/rune/src/speed.rs `LOG`, `ROTATED`), oldest first. */
const FILES = ['rune-speed.1.jsonl', 'rune-speed.jsonl'];

/** The timings a row carries, in the order they print. */
const TIMINGS = ['postMs', 'viewMs', 'healthMs'];

const finiteOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** The value at nearest rank `p` (percent) of `sorted`, ascending and non-empty. */
const rank = (sorted, p) => sorted[Math.max(1, Math.ceil((p / 100) * sorted.length)) - 1];

/**
 * The last `last` rows of the log in `dir`, newest last. A line that is not a JSON object (a torn tail, a
 * stray write) is skipped and counted on the result's `skipped`, over both files and not only the kept
 * rows, since a bad line has no place in the window; a log not yet written reads as none.
 */
export function readRows(dir, last = 200) {
  const rows = [];
  let skipped = 0;
  for (const name of FILES) {
    let text;
    try {
      text = fs.readFileSync(path.join(dir, name), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      throw err;
    }
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        row = null;
      }
      if (row && typeof row === 'object' && !Array.isArray(row)) rows.push(row);
      else skipped += 1;
    }
  }
  const kept = rows.slice(Math.max(0, rows.length - last));
  return Object.assign(kept, { skipped });
}

/** The `action` of the row Rune writes when an archive view lands (deck/rune/src/speed.rs `archive_built`). */
const ARCHIVE_ACTION = 'archive-view';

/**
 * p50, p95 and max of each timing over the press rows of `all`, how many rows lacked it, and the newest press
 * row's store size; the archive rows are summarised apart as `archive` (null when there are none).
 */
export function summarise(all) {
  const rows = all.filter((row) => row.action !== ARCHIVE_ACTION);
  const builds = all
    .filter((row) => row.action === ARCHIVE_ACTION)
    .map((row) => finiteOrNull(row.buildMs))
    .filter((v) => v !== null)
    .sort((a, b) => a - b);
  const archive = builds.length ? { n: builds.length, p50: rank(builds, 50), p95: rank(builds, 95) } : null;
  const fields = {};
  for (const field of TIMINGS) {
    const values = rows.map((row) => finiteOrNull(row[field])).filter((v) => v !== null).sort((a, b) => a - b);
    const missing = rows.length - values.length;
    fields[field] = values.length
      ? { p50: rank(values, 50), p95: rank(values, 95), max: values[values.length - 1], missing }
      : { p50: null, p95: null, max: null, missing };
  }
  const newest = rows[rows.length - 1] ?? {};
  return { count: rows.length, fields, store: { bytes: finiteOrNull(newest.storeBytes), items: finiteOrNull(newest.storeItems) }, archive };
}

/** The lines `pilot speed` prints for `summary` (an archive line last, when archive rows exist); `skipped` lines the log could not parse are named on the store line. */
function speedLines(summary, skipped = 0) {
  const ms = (v) => (v === null ? '-' : `${v} ms`);
  const lines = TIMINGS.map((field) => {
    const f = summary.fields[field];
    return `${field} p50 ${ms(f.p50)} p95 ${ms(f.p95)} max ${ms(f.max)} (${summary.count} rows, ${f.missing} missing)`;
  });
  const { bytes, items } = summary.store;
  const tail = skipped ? `, ${skipped} unreadable lines skipped` : '';
  lines.push(`store ${bytes ?? '-'} bytes, ${items ?? '-'} items (newest row${tail})`);
  const { archive } = summary;
  if (archive) lines.push(`archive build p50 ${ms(archive.p50)} p95 ${ms(archive.p95)} (${archive.n} builds)`);
  return lines;
}

/** `pilot speed [--last N]` over the log in `dir` (the deck's store dir); exit 0, or 2 on a usage error. */
export function main(args, { dir, out, err }) {
  let last = 200;
  if (args.length) {
    if (args.length !== 2 || args[0] !== '--last' || !/^[1-9]\d{0,6}$/.test(args[1])) {
      err.write('usage: pilot speed [--last N]   (N a whole number, 1 or more)\n');
      return 2;
    }
    last = Number(args[1]);
  }
  const rows = readRows(dir, last);
  if (!rows.length) {
    const tail = rows.skipped ? ` (${rows.skipped} unreadable lines skipped)` : '';
    out.write(`no speed rows yet in ${path.join(dir, FILES[1])}${tail}\n`);
    return 0;
  }
  out.write(`${speedLines(summarise(rows), rows.skipped).join('\n')}\n`);
  return 0;
}
