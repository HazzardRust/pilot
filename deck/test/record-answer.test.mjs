/**
 * deck-store-speed S2 (spec 5, 7; L1, L2): `GET /api/record` reads `deck.json` once per change of it, through one
 * shared deep-frozen snapshot, and answers the same JSON the route composed from a fresh read per helper. Every test
 * runs a deck of its own on a free port over a temp store, never 4321.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mock, test } from 'node:test';

import { digestsOf } from '../digest.mjs';
import { KIND_CHAT, KIND_HANDOFF } from '../items.mjs';
import { lanesOf } from '../lanes.mjs';
import { idleRecordOf } from '../listen-idle.mjs';
import { owedThreadsOf } from '../owed.mjs';
import { openWindow } from '../read.mjs';
import { runState } from '../run-state.mjs';
import { callTool } from '../server.mjs';
import {
  addReply, budgetFor, coPilotFor, listItems, recordForTicket, registerRun, resumableRecordFor, yellowHeadOf,
} from '../store.mjs';
import { deckSnapshot } from '../store-snapshot.mjs';
import { deckOnAPort, postStored } from '../testUtils.mjs';
import { workSince } from '../work.mjs';

const REPO = path.join('D:', 'work', 'record-answer');
const HOUR = 60 * 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

/** The `deck.json` read opens a call makes, as press-read-once counts them. */
async function opensOf(call) {
  const open = fs.openSync;
  let opens = 0;
  const spy = mock.method(fs, 'openSync', function (file, flags, ...rest) {
    if (String(file).endsWith('deck.json') && (flags === undefined || flags === 'r')) opens += 1;
    return open.call(this, file, flags, ...rest);
  });
  try {
    await call();
  } finally {
    spy.mock.restore();
  }
  return opens;
}

/**
 * The five paths' store: a yellow ticket with a signed plan and its record (the yellow head and the `?ticket=`
 * record), an open hand-off, then a pilot chat whose last word is the user's after it (owed `unanswered`, idle
 * `wakes`), and nothing live in the directory, so the pilot is idle.
 */
function aStore() {
  const run = registerRun({ repo: REPO, pid: process.pid });
  const ticket = postStored({
    kind: 'ticket', title: 'Speed', body: 'x', repo: REPO, sliceCount: 2, state: 'yellow',
    plan: { artefact: 'docs/design/speed/architecture.md', branch: 'feat/speed', sha: 'abc1234', slug: 'speed', sliceCount: 2, gate1: 'itm_0a' },
  });
  callTool('deck_status', { run: run.id, slug: 'speed', ticket: ticket.id, slices: [] });
  const handoff = postStored({ kind: KIND_HANDOFF, title: 'Let go', body: 'idle', repo: REPO, postedAt: ago(2 * HOUR) });
  const chat = postStored({
    kind: KIND_CHAT, title: 'Talk', body: 'hi', repo: REPO, postedAt: ago(3 * HOUR),
    replies: [{ from: 'user', text: 'are you there?', repliedAt: ago(HOUR), seq: 1 }],
  });
  return { ticket, handoff, chat };
}

const ask = async (base, query) => {
  const response = await fetch(`${base}/api/record?${query}`);
  assert.equal(response.status, 200, `GET /api/record?${query}`);
  return response.json();
};

/** The route as it was composed before this slice: every helper on a fresh read of its own (the oracle for spec 5's "same JSON"). */
function freshAnswer(repo, ticket) {
  const found = ticket === undefined
    ? { record: resumableRecordFor(repo), yellow: yellowHeadOf(repo) }
    : recordForTicket(repo, ticket);
  const items = listItems();
  const coPilot = coPilotFor(repo);
  const owed = owedThreadsOf(items, repo, coPilot);
  return JSON.parse(JSON.stringify({
    ...found, ...(ticket !== undefined && { state: runState(found.record) }), budget: budgetFor(repo).main, coPilot, lanes: lanesOf(repo),
    owed, work: workSince(items, repo),
    ...idleRecordOf(items, repo, coPilot),
    digests: digestsOf(items, repo, owed),
    openThreads: { ids: openWindow(items.filter((item) => item.repo === repo && item.kind !== KIND_CHAT), 20).items.map((item) => item.id) },
    starts: [],
  }));
}

test('a record ask opens deck.json neither after a write nor on a repeat', async (t) => {
  const base = await deckOnAPort(t);
  const { chat, ticket } = aStore();
  const query = `repo=${encodeURIComponent(REPO)}`;

  addReply(chat.id, 'a write before the ask');
  const first = await opensOf(() => ask(base, query));
  const repeat = await opensOf(() => ask(base, query));
  addReply(chat.id, 'a write before the ticket ask');
  const ticketFirst = await opensOf(() => ask(base, `${query}&ticket=${ticket.id}`));

  assert.deepEqual({ first, repeat, ticketFirst }, { first: 0, repeat: 0, ticketFirst: 0 });
});

test('the answer is unchanged: yellow head, ticket record, owed, idle with wakes and lanes as a fresh read per helper gives them', async (t) => {
  const base = await deckOnAPort(t);
  const { ticket, chat } = aStore();
  const query = `repo=${encodeURIComponent(REPO)}`;

  const plain = await ask(base, query);
  assert.deepEqual(plain.yellow.ticket, { id: ticket.id, title: 'Speed' }, 'the yellow head');
  assert.equal(plain.yellow.record.slug, 'speed');
  assert.equal(plain.record, null, "a yellow ticket's record is never the main slot's");
  assert.deepEqual(plain.owed, [{ id: chat.id, line: 'are you there?', why: 'unanswered' }], 'owed');
  assert.equal(plain.idle.idle, true);
  assert.deepEqual(plain.idle.wakes, [chat.id], 'idle with wakes');
  assert.equal(plain.lanes.coPilot.startsWith('co-pilot: '), true, 'lanes');
  const handoff = listItems().find((item) => item.kind === KIND_HANDOFF);
  assert.deepEqual(plain.openThreads, { ids: [ticket.id, handoff.id] }, 'open threads: the chat left out, nothing cut');
  assert.deepEqual(plain.digests, { digests: [], more: [] }, 'the owed chat is never digested');
  assert.deepEqual(plain, freshAnswer(REPO));

  const byTicket = await ask(base, `${query}&ticket=${ticket.id}`);
  assert.equal(byTicket.record.slug, 'speed', 'the ticket record');
  assert.equal(byTicket.ticket.id, ticket.id);
  assert.deepEqual(byTicket, freshAnswer(REPO, ticket.id));
});

test('no helper mutates the shared parse: the five paths answer over the deep-frozen snapshot', async (t) => {
  const base = await deckOnAPort(t);
  const { ticket } = aStore();
  const query = `repo=${encodeURIComponent(REPO)}`;

  await ask(base, query);
  const deck = deckSnapshot();
  assert.ok(Object.isFrozen(deck.items) && Object.isFrozen(deck.items[0]) && Object.isFrozen(deck.records), 'the snapshot is deep-frozen');
  const { recordAnswer } = await import('../record-answer.mjs');
  const plain = recordAnswer(new URLSearchParams(query), deck);
  const byTicket = recordAnswer(new URLSearchParams(`${query}&ticket=${ticket.id}`), deck);

  assert.equal(plain.yellow.ticket.id, ticket.id);
  assert.equal(plain.owed.length, 1);
  assert.equal(plain.idle.wakes.length, 1);
  assert.equal(typeof plain.lanes.refusal === 'string' || plain.lanes.refusal === null, true);
  assert.equal(byTicket.record.slug, 'speed');
  // A refusal over the frozen deck is the helper's own, never a TypeError from a write.
  assert.throws(() => recordAnswer(new URLSearchParams(`${query}&ticket=itm_ffffffffffff`), deck), { name: 'DeckRefusal', message: /itm_ffffffffffff/ });
});
