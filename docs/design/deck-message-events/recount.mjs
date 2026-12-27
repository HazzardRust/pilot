#!/usr/bin/env node
/**
 * deck-message-events spec 4: the read-only recount of the deck's own lines on a copy of the store.
 *
 *   node docs/design/deck-message-events/recount.mjs <deck.json copy> [archive.json copy…]
 *
 * Stores are merged by id, the first file naming an item winning. `lines` are the stored `from: 'deck'` messages.
 * `landing ended short` is how many read that way before this run (every one off a question that is not a report due) and
 * by `readDeckLine` now. `quiet` is how many report an event that no longer wakes: by the event they name, else, for a
 * line stored before events, by its writer's own words. Reads its arguments, writes nothing.
 */

import fs from 'node:fs';

import { EVENTS, REPORT_DUE, readDeckLine } from '../../../hooks/lib/deck-events.js';

const SHORT = 'landing ended short';
/** How each quiet event's writer opened its line before events; a landing's progress was already quiet. */
const QUIET_WORDS = {
  'pr-opened': /^feature PR #\d+ opened$/,
  replanned: /^Replanned at /,
  'worktrees-pruned': /^worktrees after /,
  'drift-kept': /^Drift \(/,
};

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('usage: node recount.mjs <deck.json copy> [archive.json copy…]');
  process.exit(2);
}

const items = new Map();
for (const file of files) for (const item of JSON.parse(fs.readFileSync(file, 'utf8')).items) if (!items.has(item.id)) items.set(item.id, item);
const lines = [...items.values()].flatMap((item) => (item.replies ?? []).filter((line) => line.from === 'deck').map((line) => ({ item, line })));

const quietEvent = ({ line }) => (line.event === undefined
  ? Object.keys(QUIET_WORDS).find((event) => QUIET_WORDS[event].test(line.text))
  : EVENTS[line.event]?.wakes === false ? line.event : undefined);
const quiet = Object.entries(Object.groupBy(lines, (each) => quietEvent(each) ?? '')).filter(([event]) => event !== '');
const before = lines.filter(({ item, line }) => item.kind !== 'question' && line.text !== REPORT_DUE).length;
const now = lines.filter(({ item, line }) => readDeckLine(line, item).state === SHORT).length;

console.log(`lines: ${lines.length}`);
console.log(`${SHORT}: ${now} (before: ${before})`);
console.log(`quiet: ${quiet.reduce((sum, [, each]) => sum + each.length, 0)} (before: 0)${quiet.map(([event, each]) => `\n  ${event}: ${each.length}`).join('')}`);
