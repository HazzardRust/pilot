#!/usr/bin/env node
/**
 * How plainly the deck reads (plain-words spec 7): per kind, the items, the median words per sentence and the jargon
 * tokens per 100 words, over item bodies and reply texts by pilot authors only; for gate2s, how many open with the
 * five-part answer. Read-only, and it prints counts, never text: the store holds the user's own words.
 *
 *   node scripts/measure-wording.mjs --store <deck.json> [--json]
 *
 * Exit 2 on a bad argument or a store that cannot be read or parsed. There is no default store: the live deck is
 * measured only from a copy the caller names.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PLAIN_MAX_CHARS, crewRoles, plainProblems } from './pr-overview.mjs';
import { gate2AnswerGaps } from '../deck/gate2-answer.mjs';
import * as deckItems from '../deck/items.mjs';

const { KIND_GATE2, authorKind } = deckItems;

/** Every kind the deck names (its `KIND_*` exports); any other `kind` in a store is counted as `other`, so no store string is printed. */
const KNOWN_KINDS = new Set(Object.entries(deckItems).filter(([name]) => name.startsWith('KIND_')).map(([, kind]) => kind));
const OTHER_KIND = 'other';

const isWord = (word) => /[\p{L}\p{N}]/u.test(word);
const wordsOf = (text) => text.split(/\s+/).filter(isWord).length;

/** A sentence ends at `.`, `!` or `?` before a space or the end, and at a line break: a bullet or a table row is one. */
const sentenceLengths = (text) =>
  text
    .split(/\r?\n/)
    .flatMap((line) => line.split(/[.!?](?=\s|$)/))
    .map(wordsOf)
    .filter((count) => count > 0);

/**
 * `text` cut at line breaks into pieces `plainProblems` scans (at most `PLAIN_MAX_CHARS`), a longer line cut at the
 * bound. A token cut in two at that bound may go uncounted; it is a count, not a check.
 */
function chunksOf(text) {
  const chunks = [];
  let current = '';
  for (const line of text.split(/\r?\n/)) {
    for (let at = 0; at < Math.max(line.length, 1); at += PLAIN_MAX_CHARS) {
      const piece = line.slice(at, at + PLAIN_MAX_CHARS);
      if (current !== '' && current.length + 1 + piece.length > PLAIN_MAX_CHARS) {
        chunks.push(current);
        current = '';
      }
      current = current === '' ? piece : `${current}\n${piece}`;
    }
  }
  if (current !== '') chunks.push(current);
  return chunks;
}

const tokensIn = (text, roles) =>
  chunksOf(text).reduce((sum, chunk) => sum + plainProblems(chunk, roles).filter((problem) => problem.rule === 'plain-token').length, 0);

/** An item's author unset is the pilot, as the deck stamps it; a reply's `from` is a crew kind, else the user's or the deck's. */
const byPilot = (author) => typeof author === 'string' && author !== '' && author !== 'user' && authorKind(author) !== 'other';

/** The texts a pilot author wrote on `item`: its body, then its replies. */
function pilotTexts(item) {
  const texts = [];
  if ((item.author === undefined || byPilot(item.author)) && typeof item.body === 'string') texts.push(item.body);
  for (const reply of Array.isArray(item.replies) ? item.replies : []) {
    if (byPilot(reply?.from) && typeof reply.text === 'string') texts.push(reply.text);
  }
  return texts;
}

const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * One row per kind, sorted by kind: `items`, `wordsPerSentence` (the median, one place), `jargonPer100` (two places)
 * over the pilot authors' texts; for gate2, `answerFirst`, the gate2s whose `gate2AnswerGaps(body)` is empty.
 * `roles` are the crew role words, counted as jargon; empty, they are not.
 */
export function wordingCounts(items, roles) {
  const byKind = new Map();
  for (const item of items) {
    if (item === null || typeof item !== 'object') continue;
    const kind = KNOWN_KINDS.has(item.kind) ? item.kind : OTHER_KIND;
    const row = byKind.get(kind) ?? { kind, items: 0, lengths: [], words: 0, tokens: 0, answerFirst: 0 };
    byKind.set(kind, row);
    row.items += 1;
    for (const text of pilotTexts(item)) {
      for (const length of sentenceLengths(text)) row.lengths.push(length); // no spread: a huge body would overflow the call
      row.words += wordsOf(text);
      row.tokens += tokensIn(text, roles);
    }
    if (item.kind === KIND_GATE2 && gate2AnswerGaps(item.body ?? '').length === 0) row.answerFirst += 1;
  }
  return [...byKind.values()]
    .sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0))
    .map(({ kind, items: count, lengths, words, tokens, answerFirst }) => ({
      kind,
      items: count,
      wordsPerSentence: round(median(lengths), 1),
      jargonPer100: words === 0 ? 0 : round((tokens * 100) / words, 2),
      ...(kind === KIND_GATE2 ? { answerFirst } : {}),
    }));
}

const USAGE = 'usage: node scripts/measure-wording.mjs --store <deck.json> [--json]';

function argsOf(argv) {
  let store = null;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') json = true;
    else if (argv[i] === '--store' && i + 1 < argv.length && store === null) store = argv[++i];
    else return null;
  }
  return store === null || store === '' ? null : { store, json };
}

function table(rows) {
  const head = ['kind', 'items', 'words/sentence', 'jargon/100 words', 'gate2 answer first'];
  const lines = rows.map((row) => [row.kind, row.items, row.wordsPerSentence, row.jargonPer100, row.answerFirst === undefined ? '' : `${row.answerFirst} of ${row.items}`]);
  return [head, head.map(() => '---'), ...lines].map((cells) => `| ${cells.join(' | ')} |`).join('\n');
}

function main(argv) {
  const args = argsOf(argv);
  if (args === null) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  let items;
  try {
    const store = JSON.parse(fs.readFileSync(args.store, 'utf8'));
    items = Array.isArray(store?.items) ? store.items : null;
  } catch (error) {
    process.stderr.write(`cannot read the store: ${error.code ?? error.name}\n`);
    return 2;
  }
  if (items === null) {
    process.stderr.write('cannot read the store: it holds no items list\n');
    return 2;
  }
  const roles = crewRoles(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'agents'));
  const rows = wordingCounts(items, roles);
  process.stdout.write(`${args.json ? JSON.stringify(rows, null, 2) : table(rows)}\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
