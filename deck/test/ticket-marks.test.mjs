/**
 * self-right S6 (spec 9): the Tickets list says when a ticket is built with no signed plan, and carries one line per
 * running self-right, from one read for both clients. The rights come from their own log, on a store per test.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { noteRight, openRight, rightsOf } from '../rights.mjs';
import { tabFor, tabsOf } from '../tabs.mjs';
import { storeFile } from '../store.mjs';
import { registered, tempDeck } from '../testUtils.mjs';
import { renderStrips } from '../ui/render-rail.mjs';
import { readDeck } from '../view/reads.mjs';
import { ticketMarks } from '../view/ticket-marks.mjs';
import { ticketsView } from '../view/tickets.mjs';

const REPO = path.resolve('/work/marks');
const AT = '2026-12-24T10:00:00.000Z';
const PLAN = { sliceCount: 1, artefact: 'docs/design/x/architecture.md', gate1: 'itm_0000000000a1' };

const aTicket = (id, state, over = {}) => ({ id, kind: 'ticket', title: id, body: 'spec', repo: REPO, state, postedAt: AT, replies: [], ...over });
const aRecord = (ticket, ...states) => ({ ticket, slug: ticket, slices: states.map((state, n) => ({ slice: `S${n + 1}`, state })) });

/** A right on `REPO` in the deck's own log, then each of `events`; no git runs. */
function aRight(cause = {}, events = []) {
  const { id, refused } = openRight(REPO, { kind: 'problem', branch: 'ann-pilot', base: 'a'.repeat(40), text: 'the total is off by one', ...cause }, { addWorktree: () => {} });
  assert.ok(id, refused);
  for (const type of events) noteRight(id, { type });
  return id;
}

test('a ticket built with no plan says so', () => {
  const items = [
    ...['red', 'yellow', 'green'].map((state) => aTicket(state, state)),
    aTicket('signed', 'yellow', { plan: PLAN }),
    aTicket('waiting', 'yellow'),
    aTicket('unrecorded', 'red'),
    aTicket('emptied', 'red'),
  ];
  const records = [
    ...['red', 'signed'].map((id) => aRecord(id, 'implementing')),
    aRecord('yellow', 'planned', 'integrated at 6aec05b'),
    aRecord('green', 'in QA'),
    aRecord('waiting', 'planned', 'planned (added)', ''),
    { ticket: 'emptied', slug: 'emptied' },
    null,
  ];

  const { sizeOf } = ticketMarks(REPO, { records, rights: [] });

  assert.deepEqual(items.filter((ticket) => sizeOf(ticket) === 'no signed plan').map(({ id }) => id), ['red', 'yellow', 'green']);
  assert.deepEqual(['signed', 'waiting'].map((id) => sizeOf(items.find((ticket) => ticket.id === id))), [null, 'sized at Gate 1']);
});

test('a running right is one line', (t) => {
  tempDeck(t);
  const id = aRight({ text: '\n  the total is off by one\nseen on two machines' });
  const lines = () => ticketMarks(REPO, { records: [], rights: rightsOf() }).running;
  const line = [{ id, line: 'Self-right: fixing the total is off by one on ann-pilot' }];

  assert.deepEqual(lines(), line, 'fixing');
  noteRight(id, { type: 'done' });
  assert.deepEqual(lines(), line, 'reading');
  noteRight(id, { type: 'passed' });
  assert.deepEqual(lines(), line, 'landing');
  assert.deepEqual(ticketMarks(path.resolve('/work/other'), { records: [], rights: rightsOf() }).running, [], "another repository's");
  noteRight(id, { type: 'stopped', why: 'the branch moved' });
  assert.deepEqual(lines(), [], 'ended');
});

test("the usage limit's wait is one line on every repository's list, in both decks", (t) => {
  tempDeck(t);
  aRight();
  const retryAt = new Date(2026, 11, 24, 9, 5).getTime();
  const waiting = { records: [], rights: rightsOf(), limit: { retryAt, words: "You've hit your 5-hour limit · resets <b>10pm</b> (UTC)" } };
  const lines = (repo, over = {}) => ticketMarks(repo, { ...waiting, ...over }).running.map(({ line }) => line);
  const line = "Waiting for the usage limit, next try at 09:05: You've hit your 5-hour limit · resets <b>10pm</b> (UTC)";

  assert.deepEqual(lines(REPO), [line, 'Self-right: fixing the total is off by one on ann-pilot'], 'above the rest');
  assert.deepEqual(lines(path.resolve('/work/other')), [line]);
  assert.deepEqual(lines(REPO, { rights: [], limit: null }), []);
  const long = lines(REPO, { limit: { retryAt, words: 'x'.repeat(300) } })[0];
  assert.ok(long.length <= 160 && long.includes('09:05'), 'a long one is cut after its time');

  const lanes = { coPilots: {}, switches: {}, ...waiting };
  const runs = [registered({ repo: REPO, startedAt: AT, pid: process.pid })];
  const tabs = tabsOf(runs, [], {}, [], lanes);
  assert.equal(ticketsView({ items: [], runs, numbers: {}, agents: {}, added: [], lanes }, { run: REPO }).running[0].line, line, 'as Rune is given it');
  assert.ok(renderStrips(tabFor(tabs, REPO), tabs, []).includes('resets &lt;b&gt;10pm&lt;/b&gt; (UTC)</p>'), 'as the page draws it, as text');
});

test("a red check's line names the check, not its log", (t) => {
  tempDeck(t);
  aRight({ kind: 'check', check: 'gate (ubuntu-latest)', checks: ['gate (ubuntu-latest)'], text: '2026-12-24T10:00:00Z npm test\nnot ok 1' });
  assert.deepEqual(ticketMarks(REPO, { records: [], rights: rightsOf() }).running.map(({ line }) => line), ['Self-right: fixing gate (ubuntu-latest) on ann-pilot']);
});

test('a long line is cut in the problem and keeps its branch', (t) => {
  tempDeck(t);
  // 45 emoji of 2 code units each, so a plain cut would leave half of one, which Rune's JSON reader refuses.
  aRight({ text: `x${'\u{1F600}'.repeat(45)}` });
  aRight({ branch: `${'b'.repeat(120)}-pilot`, text: 'red' });

  const [first, second] = ticketMarks(REPO, { records: [], rights: rightsOf() }).running
    .map(({ line }) => line).sort((a, b) => b.includes('ann') - a.includes('ann'));

  assert.ok(first.length <= 100 && first.isWellFormed(), first);
  assert.match(first, /^Self-right: fixing x\u{1F600}+… on ann-pilot$/u);
  assert.equal(second.length, 100);
  assert.match(second, /^Self-right: fixing red on b+…$/);
});

test('an outside text cannot break the row', (t) => {
  tempDeck(t);
  aRight({ text: '<img src=x onerror=alert(1)></p><script>1</script>' });
  const items = [aTicket('itm_0000000000r1', 'red')];
  const lanes = { coPilots: {}, switches: {}, records: [], rights: rightsOf() };
  const runs = [registered({ repo: REPO, startedAt: AT, pid: process.pid })];
  const tabs = tabsOf(runs, items, {}, [], lanes);

  const [{ line }] = ticketsView({ items, runs, numbers: {}, agents: {}, added: [], lanes }, { run: REPO }).running;
  const html = renderStrips(tabFor(tabs, REPO), tabs, items);

  assert.equal(line, 'Self-right: fixing <img src=x onerror=alert(1)></p><script>1</script> on ann-pilot');
  assert.ok(html.includes('Self-right: fixing &lt;img src=x onerror=alert(1)&gt;&lt;/p&gt;&lt;script&gt;1&lt;/script&gt; on ann-pilot</p>'), 'drawn as text');
  assert.doesNotMatch(html, /<img src=x|<script>1/);
});

test('every page reads the rights from the store, and none is lost to a store it cannot read', (t) => {
  tempDeck(t);
  const id = aRight();
  assert.deepEqual(readDeck().lanes.rights.map((right) => right.id), [id]);

  const dir = path.join(path.dirname(storeFile()), 'rights');
  fs.rmSync(dir, { recursive: true });
  fs.writeFileSync(dir, 'not a directory');
  const logged = t.mock.method(console, 'error', () => {});

  assert.deepEqual(readDeck().lanes.rights, []);
  assert.equal(logged.mock.callCount(), 1, 'and the log says so');
});
