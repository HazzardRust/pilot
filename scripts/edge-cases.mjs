/**
 * The grammar of an artefact's edge cases (edge-cases-in-plans §2, L3-L4, L7): pure, no I/O.
 * §2 runs from its `## 2` heading to the next `## `; inside it, `### 2.1 Edge cases` runs to the
 * next `## ` or `### ` heading and holds one table, a row per edge case `E<n>`, its columns found
 * by their header names. A spec line with no case is named on a `None found:` line there instead,
 * its numbers before the first `;`. A fenced table, heading or line is never read.
 */

/** The eight categories every spec line is searched through (spec 1, A1). */
export const CATEGORIES = Object.freeze([
  'unsupported input',
  'at and past a limit',
  'empty',
  'repeated',
  'interrupted mid-action',
  'failure halfway',
  'more than one at once',
  'old data or an older version',
]);

const EDGE_HEADING = /^###\s+2\.1\.?\s+Edge cases\s*$/i;
const SECTION_TWO = /^## 2(?:[.\s]|$)/;
const SECTION_EIGHT = /^## 8(?:[.\s]|$)/;
const TABLE_RULE = /^\|?(?:\s*:?-+:?\s*\|)+\s*(?::?-+:?\s*)?$/;
/** A list item, numbered or bulleted; check-slices reads a slice's Tests list by it too. */
export const TEST_ITEM = /^\s*(?:\d+[.)]|[-*+])(?:\s|$)/;
const NONE_FOUND = /^None found:/;
const ID = /^E\d+$/;
const ID_CELL = /^(?:#|t|tickets?)$/i;
const SLICE = /\bS\d+\b/g;
const NUMBERS = /(\d+)\s*[-–]\s*(\d+)|\d+/g;

/** The three feedback cells, with the header each is named by in a gap. */
const FEEDBACK = [
  ['where', 'Where it shows'],
  ['says', 'What it says'],
  ['next', 'What they can do next'],
];
/** Header name (lower case, emphasis dropped) to row field. */
const COLUMNS = {
  '#': 'id',
  spec: 'spec',
  category: 'category',
  'where it shows': 'where',
  'what it says': 'says',
  'what they can do next': 'next',
  slice: 'slices',
  slices: 'slices',
  evidence: 'evidence',
};

/** Per line, true when it sits inside a ``` fence (the fence lines themselves included). */
export function fenced(lines) {
  let open = false;
  return lines.map((line) => {
    if (!line.startsWith('```')) return open;
    open = !open;
    return true;
  });
}

/** A table line's cells, split on the pipes outside code spans and not escaped. */
export function cells(text) {
  const out = [''];
  let code = false;
  const body = text.trim().replace(/^\|/, '');
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && body[i + 1] === '|') {
      out[out.length - 1] += '|';
      i++;
    } else if (ch === '`') {
      code = !code;
      out[out.length - 1] += ch;
    } else if (ch === '|' && !code) out.push('');
    else out[out.length - 1] += ch;
  }
  if (out.length > 1 && out[out.length - 1].trim() === '') out.pop();
  return out.map((cell) => cell.trim());
}

/** The numbers a text names, in order, ranges expanded: `1, 3-5` is 1, 3, 4, 5. */
function numbersIn(text) {
  const numbers = [];
  for (const [token, a, b] of text.matchAll(NUMBERS)) {
    if (a === undefined) numbers.push(String(Number(token)));
    else for (let n = Number(a); n <= Number(b) && n - Number(a) < 1000; n++) numbers.push(String(n));
  }
  return numbers;
}

const isRow = (text) => text.trimStart().startsWith('|');

/** The document's lines, fence map and the index range of a `## <n>` section's body. */
export function read(markdown) {
  const lines = String(markdown).replace(/(?:\r?\n)+$/, '').split(/\r?\n/);
  const inFence = fenced(lines);
  const body = (heading) => {
    const start = lines.findIndex((line, i) => !inFence[i] && heading.test(line));
    if (start === -1) return [0, 0];
    let end = start + 1;
    while (end < lines.length && (inFence[end] || !lines[end].startsWith('## '))) end++;
    return [start + 1, end];
  };
  return { lines, inFence, body };
}

/** The index of the first line in §2 that `heading` matches, and the range of that subsection's body, and where §2 ends; null when there is none. */
export function subsection(doc, heading) {
  const [from, to] = doc.body(SECTION_TWO);
  let at = from;
  while (at < to && (doc.inFence[at] || !heading.test(doc.lines[at]))) at++;
  if (at >= to) return null;
  let end = at + 1;
  while (end < to && (doc.inFence[end] || !/^#{2,3} /.test(doc.lines[end]))) end++;
  return { heading: at, range: [at + 1, end], sectionEnd: to };
}

/** §2 split at the edge heading: the spec part's range and the edge subsection's range, or null. */
function parts(doc) {
  const [from, to] = doc.body(SECTION_TWO);
  const edge = subsection(doc, EDGE_HEADING);
  if (!edge) return { spec: [from, to], edge: null, heading: -1 };
  return { spec: [from, edge.heading], edge: edge.range, heading: edge.heading };
}

/**
 * The first unfenced table in a range, or null: per body row its 1-based `line` and its `row`, the cells under the
 * field `columns` gives their header (lower case, emphasis dropped), a cell under any other header left out.
 */
export function tableIn({ lines, inFence }, [from, to], columns) {
  let head = -1;
  for (let i = from; i + 1 < to && head === -1; i++) {
    if (!inFence[i] && isRow(lines[i]) && TABLE_RULE.test(lines[i + 1].trim())) head = i;
  }
  if (head === -1) return null;
  const fields = cells(lines[head]).map((name) => columns[name.replace(/[*_]/g, '').trim().toLowerCase()]);
  const rows = [];
  for (let i = head + 2; i < to && !inFence[i] && isRow(lines[i]); i++) {
    const row = {};
    cells(lines[i]).forEach((cell, k) => {
      if (fields[k]) row[fields[k]] = cell;
    });
    rows.push({ line: i + 1, row });
  }
  return rows;
}

/** The edge table's rows, or null when the subsection holds no unfenced table. */
function tableRows(doc, range) {
  const blank = { id: '', spec: '', category: '', where: '', says: '', next: '', slices: '', evidence: '' };
  return tableIn(doc, range, COLUMNS)?.map(({ line, row: found }) => {
    const row = { ...blank, ...found };
    return {
      ...row,
      id: row.id.replace(/[*_`]/g, ''),
      spec: numbersIn(row.spec),
      slices: row.slices.match(SLICE) ?? [],
      line,
    };
  }) ?? null;
}

/** §2's `### 2.1 Edge cases` table rows, in order; [] when there is no unfenced table. */
export function edgeCaseRows(markdown) {
  const doc = read(markdown);
  const { edge } = parts(doc);
  return (edge && tableRows(doc, edge)) ?? [];
}

/** The rows' `E<n>` ids, `['E1', …]` in order, a row with none left out; [] when there is no table. */
export function edgeCaseIds(markdown) {
  return edgeCaseRows(markdown).map(({ id }) => id).filter((id) => ID.test(id));
}

/**
 * The spec lines in a range: each list item with its continuation, and each table body row without its id cells.
 * `n` is the number a table row or an unindented numbered item gives. With no table that has an id column and no such
 * item, the unindented bullets are numbered by place; any other line's `n` is null.
 */
function linesIn({ lines, inFence }, [from, to]) {
  const found = [];
  const bullets = [];
  let byPlace = true;
  let idCells = [0];
  let numberCell = 0;
  for (let i = from; i < to; i++) {
    if (inFence[i]) continue;
    const text = lines[i];
    if (isRow(text)) {
      if (TABLE_RULE.test(text.trim())) continue;
      const row = cells(text);
      if (TABLE_RULE.test(lines[i + 1]?.trim() ?? '')) {
        idCells = row.flatMap((cell, k) => (ID_CELL.test(cell) ? [k] : []));
        numberCell = Math.max(0, row.indexOf('#'));
        continue;
      }
      if (idCells.length > 0) byPlace = false;
      const id = row[numberCell]?.replace(/[*_]/g, '') ?? '';
      found.push({ line: i + 1, n: /^\d+$/.test(id) ? String(Number(id)) : null, text: row.filter((_, k) => !idCells.includes(k)).join(' ') });
      continue;
    }
    [idCells, numberCell] = [[0], 0];
    if (!TEST_ITEM.test(text)) continue;
    const number = /^\d+/.exec(text)?.[0];
    const item = { line: i + 1, n: number ? String(Number(number)) : null, text: text.replace(TEST_ITEM, ' ') };
    if (number) byPlace = false;
    else if (/^\S/.test(text)) bullets.push(item);
    while (i + 1 < to && !inFence[i + 1] && /^\s{2,}\S/.test(lines[i + 1]) && !TEST_ITEM.test(lines[i + 1])) item.text += ` ${lines[++i]}`;
    found.push(item);
  }
  if (byPlace) bullets.forEach((item, k) => { item.n = String(k + 1); });
  return found;
}

/** §2's spec lines above the edge heading (spec 13), as `{ line, n, text }`; [] when there are none. */
export function specLines(markdown) {
  const doc = read(markdown);
  return linesIn(doc, parts(doc).spec);
}

/** The spec numbers a `None found:` line names, ranges expanded; null when there is no such line. */
function noneFound(doc, [from, to]) {
  const at = doc.lines.findIndex((text, i) => i >= from && i < to && !doc.inFence[i] && NONE_FOUND.test(text.trim()));
  if (at === -1) return null;
  const list = doc.lines[at].trim().slice('None found:'.length).split(';')[0];
  return new Set(numbersIn(list));
}

/** §8's slice ids, the first cell of each table row that opens with `S<n>`. */
export function planSlices(doc) {
  const [from, to] = doc.body(SECTION_EIGHT);
  const ids = new Set();
  for (let i = from; i < to; i++) {
    if (doc.inFence[i] || !isRow(doc.lines[i])) continue;
    const first = /^\[?(S\d+)\b/.exec(cells(doc.lines[i])[0] ?? '');
    if (first) ids.add(first[1]);
  }
  return ids;
}

/**
 * Each gap in the plan's edge cases as `{ line, message }`, the message naming the row id and the
 * column: no table and no `None found:` line; an empty feedback cell; evidence not `test` or `look`;
 * no slice, or one not in §8; an id given twice or missing; a §2 spec line in no row and not on `None found:`.
 */
export function edgeCaseGapsAt(markdown) {
  const doc = read(markdown);
  const { spec, edge, heading } = parts(doc);
  const rows = (edge && tableRows(doc, edge)) ?? null;
  const quiet = edge ? noneFound(doc, edge) : null;
  const gaps = [];
  const gap = (line, message) => gaps.push({ line, message });
  if (!rows && !quiet) {
    gap(heading === -1 ? 1 : heading + 1, 'no ### 2.1 Edge cases table (a fenced one is not read) and no None found: line');
    return gaps;
  }
  const slices = planSlices(doc);
  const seen = new Set();
  for (const row of rows ?? []) {
    const { id } = row;
    if (!ID.test(id)) {
      gap(row.line, `the edge-case row at line ${row.line} has no E<n> id in its "#" column`);
    } else if (seen.has(id)) gap(row.line, `${id} is given twice`);
    seen.add(id);
    const name = ID.test(id) ? id : `the row at line ${row.line}`;
    for (const [field, label] of FEEDBACK) if (row[field].trim() === '') gap(row.line, `${name}: "${label}" is empty`);
    const evidence = row.evidence.replace(/`/g, '').trim().toLowerCase();
    if (evidence !== 'test' && evidence !== 'look') {
      gap(row.line, `${name}: "Evidence" is ${evidence ? `"${evidence}"` : 'empty'}; name test or look`);
    }
    if (row.slices.length === 0) gap(row.line, `${name}: "Slice" names no slice; name the S<n> that builds it`);
    for (const slice of row.slices) if (!slices.has(slice)) gap(row.line, `${name}: ${slice} is not a slice in §8`);
  }
  const covered = new Set((rows ?? []).flatMap((row) => row.spec));
  for (const { n, line } of linesIn(doc, spec)) {
    if (n !== null && !covered.has(n) && !quiet?.has(n)) gap(line, `spec ${n} is in no edge-case row and not on the None found: line`);
  }
  return gaps;
}

/** One sentence per gap in the plan's edge cases, each naming the row id and the column; [] when none. */
export function edgeCaseGaps(markdown) {
  return edgeCaseGapsAt(markdown).map(({ message }) => message);
}
