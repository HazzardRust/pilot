#!/usr/bin/env node
/**
 * resume-handed-needs spec 7: the loss sized from the store, not assumed. Reads a deck store, read-only, and prints
 * how many user replies were handed to the pilot (`delivered`), and of those how many no later pilot message
 * followed, on threads still open (`unansweredOpen`) and closed (`unansweredClosed`).
 *
 *   node docs/design/resume-handed-needs/recount.mjs <deck.json>
 *
 * A reply counts as the pilot's when its `deliveredTo` names `pilot`, or, written before `deliveredTo` existed,
 * when its thread's owner is the pilot. The store is only read: one `readFileSync`, nothing written.
 */

import fs from 'node:fs';

import { isOpen, messagesOf, ownerOf } from '../../../deck/items.mjs';

const toPilot = (item, reply) =>
  reply?.deliveredTo === undefined ? ownerOf(item) === 'pilot' : [reply.deliveredTo].flat().includes('pilot');

/** The three counts over `items`, pure. */
export function recount(items) {
  const counts = { delivered: 0, unansweredOpen: 0, unansweredClosed: 0 };
  for (const item of Array.isArray(items) ? items : []) {
    const messages = messagesOf(item);
    messages.forEach((reply, index) => {
      if (reply?.from !== 'user' || !reply.deliveredAt || !toPilot(item, reply)) return;
      counts.delivered += 1;
      if (messages.slice(index + 1).some((later) => later?.from === 'pilot')) return;
      if (isOpen(item)) counts.unansweredOpen += 1;
      else counts.unansweredClosed += 1;
    });
  }
  return counts;
}

const file = process.argv[2];
if (!file) {
  process.stderr.write('usage: node docs/design/resume-handed-needs/recount.mjs <deck.json>\n');
  process.exit(2);
}
const counts = recount(JSON.parse(fs.readFileSync(file, 'utf8')).items);
for (const [name, value] of Object.entries(counts)) process.stdout.write(`${name} ${value}\n`);
