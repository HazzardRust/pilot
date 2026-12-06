#!/usr/bin/env node
/**
 * idle-nag-grant spec 3: the read-only recount of idle nags near a co-pilot grant (notes.md, "Before measurement").
 *
 *   [SINCE=<iso|date>] [UNTIL=<iso|date>] node docs/design/idle-nag-grant/recount.mjs <deck.json> [archive.json…] <handoff-trace.jsonl>
 *
 * SINCE (a bare date means its 00:00Z) raises the lower bound: it is max(SINCE, first granted row). "cites wait" counts
 * the later-bucket "Not idle" answers matching /\b(CI|checks?|integrat\w*|gates?)\b/.
 *
 * The stores' items are merged by id, the first file naming an id winning. A nag is a reply `from: 'deck'` whose text
 * starts with `Idle itm_`; its answer is the next reply on the item not from the deck, "not idle" when it starts with
 * `Not idle`, else "other" (no answer included). A nag is near-grant when a `granted` row of the trace for the same
 * ticket falls 0-5 min before it. Only nags from the trace's first `granted` row on are counted, and with `UNTIL` set
 * (an ISO time; a bare date means through the end of that UTC day) none after it. Reads its arguments, writes nothing.
 */

import fs from 'node:fs';

const NEAR_MS = 5 * 60_000;

function fail(message) {
  console.error(`recount: ${message}`);
  process.exit(2);
}

function boundOf(name, value, unset, bareTime) {
  if (value === undefined || value === '') return unset;
  const bare = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const at = Date.parse(bare ? `${value}${bareTime}` : value);
  if (Number.isNaN(at)) fail(`${name} is not a time: ${value}`);
  return at;
}

const WAIT = /\b(CI|checks?|integrat\w*|gates?)\b/;

function itemsOf(file) {
  let store;
  try {
    store = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    fail(`${file} could not be read as a deck store: ${err.message}`);
  }
  if (!Array.isArray(store?.items)) fail(`${file} has no items array`);
  return store.items;
}

function grantsOf(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    fail(`${file} could not be read: ${err.message}`);
  }
  const grants = new Map();
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue; // a torn last line of an append-only trace
    }
    const at = Date.parse(row?.at);
    if (row?.step !== 'granted' || typeof row.ticket !== 'string' || Number.isNaN(at)) continue;
    grants.set(row.ticket, [...(grants.get(row.ticket) ?? []), at]);
  }
  return grants;
}

const args = process.argv.slice(2);
if (args.length < 2) fail('usage: recount.mjs <deck.json> [archive.json…] <handoff-trace.jsonl>');
const until = boundOf('UNTIL', process.env.UNTIL, Infinity, 'T23:59:59.999Z');
const grants = grantsOf(args.at(-1));
const firstGrant = Math.min(...[...grants.values()].flat());
if (!Number.isFinite(firstGrant)) fail(`${args.at(-1)} has no granted row`);
const since = Math.max(firstGrant, boundOf('SINCE', process.env.SINCE, -Infinity, 'T00:00:00.000Z'));

const items = new Map();
for (const file of args.slice(0, -1)) for (const item of itemsOf(file)) if (typeof item?.id === 'string' && !items.has(item.id)) items.set(item.id, item);

const count = { nags: 0, citesWait: 0, near: { notIdle: 0, other: 0 }, later: { notIdle: 0, other: 0 } };
for (const item of items.values()) {
  const replies = Array.isArray(item.replies) ? item.replies : [];
  replies.forEach((reply, index) => {
    if (reply?.from !== 'deck' || typeof reply.text !== 'string' || !reply.text.startsWith('Idle itm_')) return;
    const at = Date.parse(reply.repliedAt);
    if (Number.isNaN(at) || at < since || at > until) return;
    const answer = replies.slice(index + 1).find((next) => next?.from !== 'deck');
    const near = (grants.get(item.id) ?? []).some((granted) => granted <= at && at - granted <= NEAR_MS);
    const bucket = near ? count.near : count.later;
    if (typeof answer?.text === 'string' && answer.text.startsWith('Not idle')) {
      bucket.notIdle += 1;
      if (!near && WAIT.test(answer.text)) count.citesWait += 1;
    } else bucket.other += 1;
    count.nags += 1;
  });
}

const total = ({ notIdle, other }) => notIdle + other;
console.log(
  `nags ${count.nags} near-grant ${total(count.near)} (not idle ${count.near.notIdle}, other ${count.near.other})` +
    ` later ${total(count.later)} (not idle ${count.later.notIdle}, other ${count.later.other}) cites wait ${count.citesWait} since ${new Date(since).toISOString()}`,
);
