/**
 * Slice S3 of handoff-rate (spec 3, 7; L4, A9): a hand-off's `posted` trace row carries the token figure the
 * deck chose, never one an agent sent. Each test runs on a scratch deck (`PILOT_DECK_DIR`, where the trace is
 * written) and a scratch `HOME` (where the status line's snapshot is read), so neither real file is touched.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { KIND_CREW_HANDOFF, KIND_HANDOFF, KIND_TICKET } from '../items.mjs';
import { postedStep } from '../posted-step.mjs';
import { deckOnAPort, postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';
import { FINISHED_CLEAN } from '../runs.mjs';
import { listItems, registerRun, setSlices } from '../store.mjs';
import { chainNext } from '../chain.mjs';
import { callTool } from '../server.mjs';

const { traceFile } = createRequire(import.meta.url)('../../hooks/lib/wrapper-log.js');

const REPO = path.resolve('D:/work/alpha');
// Now, not a fixed date: an entry past the twelve-hour window is no reading (status-line-truth S2).
const NOW = Date.now();
const MINUTE = 60_000;

/** A home of this test's own whose status line last counted `tokens` for `REPO` at `at`. */
function countedAt(t, tokens, at) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-posted-'));
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(home, '.claude'));
  const entry = { dir: REPO, ctx: 20, tokens, window: 1_000_000, at: new Date(at).toISOString() };
  fs.writeFileSync(path.join(home, '.claude', 'context-usage-state.json'), JSON.stringify({ decks: { s1: entry } }));
}

const rows = () => {
  const file = traceFile();
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
};
const postedOf = (id) => rows().filter((row) => row.step === 'posted' && row.item === id);

test("a pilot hand-off's posted row carries the fresh count", (t) => {
  tempDeck(t);
  countedAt(t, 231000, NOW - 2 * MINUTE);

  postedStep({ kind: KIND_HANDOFF, id: 'itm_fresh', repo: REPO }, { tokens: 5 }, NOW);
  const [fresh] = postedOf('itm_fresh');
  assert.equal(fresh.tokens, 231000, "the deck's count, and given.tokens on a handoff is ignored");
  assert.equal(fresh.kind, KIND_HANDOFF);
});

test('a count older than ten minutes gives no figure', (t) => {
  tempDeck(t);
  countedAt(t, 231000, NOW - 11 * MINUTE);

  postedStep({ kind: KIND_HANDOFF, id: 'itm_stale', repo: REPO }, { tokens: 5 }, NOW);
  const posted = postedOf('itm_stale');
  assert.equal(posted.length, 1, 'the row is still written');
  assert.equal('tokens' in posted[0], false, 'a stale count, and the given one, write none');
});

test('a hand-off from a directory with no count writes its row without a figure', (t) => {
  tempDeck(t);
  countedAt(t, 231000, NOW);

  postedStep({ kind: KIND_HANDOFF, id: 'itm_elsewhere', repo: path.resolve('D:/work/beta') }, {}, NOW);
  const posted = postedOf('itm_elsewhere');
  assert.equal(posted.length, 1);
  assert.equal('tokens' in posted[0], false);
});

test('any other kind writes nothing', (t) => {
  tempDeck(t);
  postedStep({ kind: 'question', id: 'itm_q', repo: REPO }, { tokens: 5 }, NOW);
  assert.deepEqual(rows(), []);
});

test("a crew hand-off's posted row carries the guard's figure", (t) => {
  tempDeck(t);
  countedAt(t, 1000, Date.now());

  callTool('deck_post', { kind: KIND_CREW_HANDOFF, title: 'Handoff: pilot-co-pilot paused itself', body: 'Brief a fresh one.', repo: REPO, tokens: 262000 });
  const stored = listItems().find((item) => item.kind === KIND_CREW_HANDOFF);
  assert.ok(stored, 'the crew hand-off is stored');
  assert.equal('tokens' in stored, false, 'the stored item has no tokens field');
  const [posted] = postedOf(stored.id);
  assert.equal(posted.tokens, 262000, "the guard's figure, not the directory's count");
});

test("an agent's deck_post cannot set a crew hand-off's figure", async (t) => {
  // The MCP schema is advice to the model, not a guard (client.mjs `waitWindowMs`): the client drops `tokens` on the way out.
  const base = await deckOnAPort(t);
  const previous = process.env.PILOT_DECK_PORT;
  process.env.PILOT_DECK_PORT = new URL(base).port;
  t.after(() => {
    if (previous === undefined) delete process.env.PILOT_DECK_PORT;
    else process.env.PILOT_DECK_PORT = previous;
  });
  const client = await import('../client.mjs?posted-step');

  await client.callDeckTool('deck_post', { kind: KIND_CREW_HANDOFF, title: 'Handoff: forged', body: 'Brief a fresh one.', tokens: 1 });
  const stored = listItems().find((item) => item.kind === KIND_CREW_HANDOFF);
  assert.ok(stored, 'the post itself is taken');
  const [posted] = postedOf(stored.id);
  assert.equal('tokens' in posted, false, "an agent's tokens never reaches the trace");
});

/** Two live runs in REPO, the owner's entry 100k and a minute old, the sibling's 900k and a second old (S6). */
function twoLiveRuns(t) {
  tempDeck(t);
  countedAt(t, 0, NOW);
  const file = path.join(process.env.HOME, '.claude', 'context-usage-state.json');
  const entry = (k, ago) => ({ dir: REPO, ctx: null, tokens: k * 1000, at: new Date(Date.now() - ago).toISOString() });
  fs.writeFileSync(file, JSON.stringify({ decks: { 'sess-own': entry(100, MINUTE), 'sess-sib': entry(900, 1000) } }));
  const own = registerRun({ repo: REPO, pid: process.pid, session: 'sess-own' });
  registerRun({ repo: REPO, pid: process.ppid, session: 'sess-sib' });
  return own;
}

test("deck_post's posted row carries the posting run's count, not a newer sibling's (status-line-truth S6)", (t) => {
  const own = twoLiveRuns(t);

  callTool('deck_post', { kind: KIND_HANDOFF, title: 'Next run: x', body: 'spec', repo: REPO, run: own.id });
  const [posted] = postedOf(listItems().find((item) => item.kind === KIND_HANDOFF).id);
  assert.equal(posted.tokens, 100000);
});

test("a finish chains on the finishing run's own count, not a newer sibling's (status-line-truth S6)", (t) => {
  const own = twoLiveRuns(t);
  const ticket = postStored({ kind: KIND_TICKET, sliceCount: 60, title: 'Next', body: shapedTicketBody('spec'), repo: REPO });

  const said = callTool('deck_status', { run: own.id, slices: [], slug: 'feature-one', finished: FINISHED_CLEAN, principles: { ran: false, why: 'fixture: no principles pass' } });
  assert.match(JSON.stringify(said), new RegExp(`took ${ticket.id} live here`), 'under its own mark: taken in place');
  assert.equal(listItems().filter((item) => item.kind === KIND_HANDOFF).length, 0, 'no hand-off on the sibling\'s 900k');
});

test('a chained hand-off writes its posted row', (t) => {
  tempDeck(t);
  countedAt(t, 240000, Date.now());
  const run = registerRun({ repo: REPO, pid: process.pid });
  postStored({ kind: KIND_TICKET, sliceCount: 60, title: 'Next', body: shapedTicketBody('spec'), repo: REPO });
  setSlices(run.id, [], undefined, { slug: 'feature-one', finished: FINISHED_CLEAN, principles: { ran: false, why: 'fixture: no principles pass' } });

  const { handoff } = chainNext(REPO, { pastMark: () => true });
  assert.ok(handoff, 'a clean finish over the mark chains one hand-off');
  const posted = postedOf(handoff.id);
  assert.equal(posted.length, 1, 'one posted row for the chained item');
  assert.equal(posted[0].tokens, 240000);
});
