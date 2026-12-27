/**
 * The grammar of a plan's function list (picture-first spec 9; L10, A11): pure, no I/O. `### 2.2 Functions` in §2
 * holds one table, a row per function `F<n>` of each screen the plan copies or changes, its columns found by their
 * header names, or one line `No screen: <why>` in its place. A slice's header names its share on a `Functions:` line.
 * A fenced table or line is never read.
 */
import { fenced, planSlices, read, subsection, tableIn } from './edge-cases.mjs';

const HEADING = /^###\s+2\.2\.?\s+Functions\s*$/i;
const COLUMNS = { '#': 'id', screen: 'screen', function: 'function', seen: 'seen', 'built by': 'built' };
const ID = /^F[1-9]\d*$/;
const NO_SCREEN = /^No screen:\s*(.*)$/;
/** A line that opens with a function id in a cell, with or without the row's leading pipe. */
const FUNCTION_ROW = /^\s*\|?\s*[*_`]*F\d+[*_`]*\s*\|/;
const SEEN = /\bscreen\b|\bcode\s+\S/i;
const LEFT_OUT = /^[*_`]*left out:[*_`]*\s*(.*)$/i;
const BUILT = /^\[?(S\d+)(?:\]\([^)]*\))?$/;

const plain = (cell) => cell.replace(/[*_`]/g, '').trim();

/** The section's table rows and `No screen:` line, each null when there is none; null with no section. */
function listOf(doc) {
  const found = subsection(doc, HEADING);
  if (!found) return null;
  const { heading, range: [from, to], sectionEnd } = found;
  const rows = tableIn(doc, [from, to], COLUMNS)?.map(({ line, row }) => {
    const { id = '', screen = '', function: what = '', seen = '', built = '' } = row;
    const leftOut = LEFT_OUT.exec(built)?.[1].trim() ?? '';
    return { id: plain(id), screen, function: what, seen, slice: BUILT.exec(plain(built))?.[1] ?? '', leftOut, line, built };
  }) ?? null;
  const at = doc.lines.findIndex((text, i) => i >= from && i < to && !doc.inFence[i] && NO_SCREEN.test(text.trim()));
  const none = at === -1 ? null : { line: at + 1, why: NO_SCREEN.exec(doc.lines[at].trim())[1] };
  return { heading, from, sectionEnd, rows, none };
}

/** §2.2's rows in order, `slice` or `leftOut` being `''` when the row gives the other; [] with no unfenced table. */
export function functionRows(markdown) {
  return (listOf(read(markdown))?.rows ?? []).map(({ built, ...row }) => row);
}

/**
 * Each gap in the plan's function list, at its line: no section, neither or both of a table and `No screen:`, a bare
 * `No screen:`, a row outside the one table, a missing or repeated id, an empty cell, and a function with no slice
 * of §8 and no reason it is left out.
 */
export function functionGaps(markdown) {
  const doc = read(markdown);
  const list = listOf(doc);
  const either = 'write the table, or "No screen: <why>"';
  if (!list) return [{ line: 1, message: `no ### 2.2 Functions section in §2: ${either}` }];
  const { heading, from, sectionEnd, rows, none } = list;
  const gaps = [];
  const gap = (line, message) => gaps.push({ line, message });
  if (none && none.why === '') gap(none.line, '"No screen:" owes a reason; write "No screen: <why>"');
  if (none && rows) gap(none.line, 'a function table and a "No screen:" line; keep one');
  if (!none && !rows?.length) gap(heading + 1, `### 2.2 Functions lists no function (a fenced table is not read): ${either}`);
  const inTable = new Set((rows ?? []).map(({ line }) => line));
  // To the end of §2: a `### <screen>` heading ends the section, and the rows below it would go unread.
  for (let i = from; i < sectionEnd; i++) {
    if (!doc.inFence[i] && !inTable.has(i + 1) && FUNCTION_ROW.test(doc.lines[i])) gap(i + 1, `the function row at line ${i + 1} is outside the first table; keep every function in one table`);
  }
  const slices = planSlices(doc);
  const seen = new Set();
  for (const row of rows ?? []) {
    const { id, line } = row;
    const name = ID.test(id) ? id : `the function row at line ${line}`;
    if (!ID.test(id)) gap(line, `${name} has no F<n> id in its "#" column`);
    else if (seen.has(id)) gap(line, `${id} is given twice`);
    seen.add(id);
    if (row.screen === '') gap(line, `${name}: "Screen" is empty`);
    else if (row.screen.includes(':')) gap(line, `${name}: "Screen" holds a colon, which a "Reference:" line cannot name`);
    if (row.function === '') gap(line, `${name}: "Function" is empty`);
    if (!SEEN.test(row.seen)) gap(line, `${name}: "Seen" is ${row.seen ? `"${row.seen}"` : 'empty'}; name screen, code <path>, or both`);
    if (row.slice && !slices.has(row.slice)) gap(line, `${name}: ${row.slice} is not a slice in §8`);
    if (!row.slice && !row.leftOut) gap(line, `${name}: "Built by" is ${row.built ? `"${row.built}"` : 'empty'}; name one S<n>, or "left out: <why>"`);
  }
  return gaps;
}

/** The ids on a slice's `Functions:` line, ranges expanded: `Functions: F1, F3-F5` is F1, F3, F4, F5. `text` is that line or the whole file; [] for `none, <why>` or no line. */
export function functionIds(text) {
  const lines = String(text).split(/\r?\n/);
  const inFence = fenced(lines);
  const line = lines.find((l, i) => !inFence[i] && l.startsWith('Functions:'));
  if (!line || /^Functions:\s*none\b/.test(line)) return [];
  const ids = new Set();
  for (const [, a, b = a] of line.matchAll(/\bF(\d+)(?:\s*[-–]\s*F(\d+))?\b/g)) {
    for (let n = Number(a); n <= Number(b) && n - Number(a) < 1000; n++) ids.add(`F${n}`);
  }
  return [...ids];
}
