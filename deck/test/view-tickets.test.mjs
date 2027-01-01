/**
 * rune-deck-ui S15 (spec 2, 3): the Tickets panel as data. Its three queues, rows, arrows and Continue states
 * are the ones the page's `renderStrips` draws for the same reads.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registered } from '../testUtils.mjs';

const { ticketsView } = await import('../view/tickets.mjs');
const { viewOf } = await import('../view/index.mjs');
const { renderStrips } = await import('../ui/render-rail.mjs');
const { tabFor, tabsOf } = await import('../tabs.mjs');
const { repoKey } = await import('../items.mjs');

const MINE = 'C:/work/pilot';
const AT = '2026-11-20T10:00:00.000Z';

const aTicket = (id, state, over = {}) => ({
  id, kind: 'ticket', title: `ticket ${id}`, body: 'spec', repo: MINE, state, postedAt: AT, replies: [], ...over,
});

const reads = (items, switches = {}) => ({
  seq: 1, items, runs: [registered({ repo: MINE, startedAt: AT, pid: process.pid })], numbers: {}, agents: {}, added: [],
  lanes: { coPilots: {}, switches, records: [] }, held: [], alerts: {},
});

/** The page's own Tickets panel for these reads: per queue, each row's title, state label, arrows and Continue. */
function pageRows(r) {
  const tabs = tabsOf(r.runs, r.items, r.agents, r.added, r.lanes);
  const html = renderStrips(tabFor(tabs, MINE), tabs, r.items);
  return Object.fromEntries(
    html.split('<details class="ticket-queue" data-queue="').slice(1).map((queue) => {
      const colour = queue.slice(0, queue.indexOf('"'));
      const rows = [...queue.matchAll(/<li data-state[^>]*>(.*?)<details class="body">/gs)].map(([, row]) => ({
        name: row.match(/<a href="\/thread\/[^"]*">([^<]*)<\/a>/)[1],
        state: row.match(/<span class="ticket-state"[^>]*>([^<]*)</)[1],
        ...((mark) => mark && { step: mark[1], words: mark[2] })(row.match(/<a class="waiting-on-you" href="\/thread\/([^"]*)">([^<]*)</)),
        up: /value="up"(?! title="Move up" aria-label="Move up" disabled)/.test(row),
        down: /value="down"(?! title="Move down" aria-label="Move down" disabled)/.test(row),
        switch: row.match(/data-switch="(\w+)"/)?.[1] ?? null,
      }));
      return [colour, rows];
    }),
  );
}

const flat = (view) =>
  Object.fromEntries(
    view.groups.map(({ colour, rows }) => [
      colour,
      rows.map(({ name, state, waiting, canMove, switch: swap }) => ({ name, state, ...(waiting?.step && { step: waiting.step.id, words: waiting.words }), up: canMove.up, down: canMove.down, switch: swap })),
    ]),
  );

// waiting-on-you spec 2, 3, 5: both clients say the same mark, step and tickets it starts after.
test('a ticket that waits says so alike on the page and in the view', () => {
  const items = [
    aTicket('itm_0000000000y1', 'yellow', { startsAfter: ['itm_0000000000g1'] }),
    aTicket('itm_0000000000y2', 'yellow'),
    aTicket('itm_0000000000g1', 'green'),
    { id: 'itm_0000000000w1', kind: 'walkthrough', title: 'look', body: 'look', repo: MINE, ticket: 'itm_0000000000g1', postedAt: AT, replies: [] },
  ];
  const r = reads(items);
  const view = ticketsView(r, { run: MINE });
  assert.deepEqual(flat(view), pageRows(r));
  const rows = Object.fromEntries(view.groups.flatMap((group) => group.rows).map((row) => [row.id, row]));
  assert.equal(rows.itm_0000000000y1.state, 'planned');
  assert.deepEqual(rows.itm_0000000000y1.waiting, { step: { id: 'itm_0000000000w1', needs: 'walkthrough' }, after: [{ id: 'itm_0000000000g1', title: 'ticket itm_0000000000g1' }], own: false, words: 'waiting on you: walkthrough' });
  assert.equal(rows.itm_0000000000y2.waiting, null);
  // A heading counts its rows with a step of their own: y1 only waits for g1, whose step it is.
  assert.deepEqual(view.groups.map(({ waiting }) => waiting), [0, 0, 1]);
  const tabs = tabsOf(r.runs, r.items, r.agents, r.added, r.lanes);
  const html = renderStrips(tabFor(tabs, MINE), tabs, r.items);
  assert.match(html, /<summary data-count="3, 1 waiting on you">Tickets</);
  assert.deepEqual([...html.matchAll(/<summary>(\w+) <span class="count">([^<]*)<\/span>/g)].map(([, heading, count]) => `${heading} ${count}`), ['Red 0', 'Yellow 2', 'Green 1, 1 waiting on you']);
  assert.match(html, /<p class="starts-after">after <a href="\/thread\/itm_0000000000g1">/);
});

test('the queues are the page\'s', () => {
  const items = [
    aTicket('itm_0000000000r1', 'red'),
    aTicket('itm_0000000000r2', 'red'),
    aTicket('itm_0000000000r3', 'red'),
    aTicket('itm_0000000000y1', 'yellow'),
    aTicket('itm_0000000000g1', 'green'),
  ];
  // A switch pending to r3 on the main lane: r3 is lit, every other red Continue locked and the red arrows with it.
  const r = reads(items, { [repoKey(MINE)]: { main: { to: 'itm_0000000000r3', from: null, at: AT } } });

  const view = ticketsView(r, { run: MINE });

  assert.deepEqual(view.groups.map(({ colour, label }) => [colour, label]), [['red', 'Red'], ['yellow', 'Yellow'], ['green', 'Green']]);
  assert.deepEqual(flat(view), {
    red: [
      { name: 'ticket itm_0000000000r1', state: 'planning', up: false, down: false, switch: 'locked' },
      { name: 'ticket itm_0000000000r2', state: 'planning', up: false, down: false, switch: 'locked' },
      { name: 'ticket itm_0000000000r3', state: 'planning', up: false, down: false, switch: 'pending' },
    ],
    yellow: [{ name: 'ticket itm_0000000000y1', state: 'planned', up: false, down: false, switch: 'idle' }],
    green: [{ name: 'ticket itm_0000000000g1', state: 'needs you', up: false, down: false, switch: null }],
  });
  assert.deepEqual(flat(view), pageRows(r), 'the page draws the same rows');
  assert.equal(view.groups[0].rows[0].href, '/thread/itm_0000000000r1');
  assert.equal(view.repo, MINE);
});

test('with no switch pending the arrows move within a queue', () => {
  const r = reads([aTicket('itm_0000000000r1', 'red'), aTicket('itm_0000000000r2', 'red'), aTicket('itm_0000000000r3', 'red')]);

  const [red] = ticketsView(r, { run: MINE }).groups;

  assert.deepEqual(red.rows.map(({ canMove }) => canMove), [
    { up: false, down: true },
    { up: true, down: true },
    { up: true, down: false },
  ]);
  assert.deepEqual(red.rows.map(({ switch: swap }) => swap), [null, 'idle', 'idle'], 'the next ticket is in hand');
  assert.deepEqual(flat(ticketsView(r, { run: MINE })), pageRows(r));
});

test('a row carries the page row\'s further lines', () => {
  const plan = { sliceCount: 2, artefact: 'docs/design/x/architecture.md', gate1: 'itm_0000000000a1' };
  const items = [
    aTicket('itm_0000000000r1', 'red', { plan, body: '> the spec' }),
    aTicket('itm_0000000000r2', 'red', { sliceCount: 4, recut: { why: 'too big' } }),
    { id: 'itm_0000000000q1', kind: 'question', title: 'Which?', ticket: 'itm_0000000000r1', blocking: true, postedAt: AT, replies: [] },
    { id: 'itm_0000000000q2', kind: 'question', title: 'Done?', ticket: 'itm_0000000000r1', resolvedAt: AT, postedAt: AT, replies: [] },
  ];
  const html = renderStrips(tabFor(tabsOf(reads(items).runs, items, {}, [], reads(items).lanes), MINE), [], items);

  const [first, second] = ticketsView(reads(items), { run: MINE }).groups[0].rows;

  const { id, name, href, state, canMove, switch: _, ...lines } = first;
  assert.deepEqual(lines, {
    next: 'main', mark: 'in-hand', live: false, recut: null, questions: { count: 1, blocking: 1 }, parts: '2 slices', size: null,
    artefact: { name: plan.artefact, gate1: plan.gate1 },
    threads: [{ id: 'itm_0000000000q1', kind: 'question', title: 'Which?' }], spec: '> the spec',
    waiting: { step: { id: 'itm_0000000000q1', needs: 'question' }, after: [], own: true, words: 'waiting on you: question' },
  });
  assert.match(html, /<span class="next">next<\/span><a href="\/thread\/itm_0000000000r1">/, 'the page marks the same next');
  assert.match(html, /1 question \(1 blocking\)/);
  assert.deepEqual([second.next, second.mark, second.recut, second.parts, second.size, second.threads], [null, null, 'too big', null, 'sized at Gate 1', []]);
});

test('a deck with no tickets has empty queues, and the overview none', () => {
  assert.deepEqual(ticketsView(reads([]), { run: MINE }).groups.map(({ rows }) => rows), [[], [], []]);
  assert.deepEqual(ticketsView({ ...reads([]), runs: [] }, {}), { repo: null, groups: [], running: [], reminders: [] });
  assert.equal(viewOf(reads([aTicket('itm_0000000000r1', 'red')]), { screen: 'home', run: MINE }).regions.tickets.groups[0].rows.length, 1);
});

// system-reminders spec 5, E9, E11.
test('waiting reminders are listed with when, and with none there is no heading', () => {
  const pageOf = (r) => {
    const tabs = tabsOf(r.runs, r.items, r.agents, r.added, r.lanes);
    return renderStrips(tabFor(tabs, MINE), tabs, r.items);
  };
  const aReminder = (id, over) => ({ id, kind: 'reminder', title: `check ${id}`, body: 'b', repo: MINE, finished: [], postedAt: '2026-11-20T12:00:00.000Z', replies: [], ...over });
  const r = reads([
    aReminder('itm_0000000000a1', { when: { days: 3 } }),
    aReminder('itm_0000000000a2', { when: { tickets: 6 }, finished: ['itm_0000000000t1'] }),
    aReminder('itm_0000000000a3', { when: { days: 1 }, dueAt: AT }),
    aReminder('itm_0000000000a4', { when: { days: 1 }, resolvedAt: AT }),
    aReminder('itm_0000000000a5', { when: { days: 1 }, repo: 'C:/work/other' }),
  ]);
  const { reminders } = ticketsView(r, { run: MINE });
  assert.deepEqual(reminders.map(({ when }) => when), ['on 23 November', 'after 6 finished tickets, 1 so far', 'due now']);
  for (const { id, title, when } of reminders) assert.ok(pageOf(r).includes(`<a href="/thread/${id}">${title}</a><span class="when">${when}</span>`), title);
  assert.ok(!pageOf(reads([])).includes('class="reminders"'));
});

test('the co-pilot lane locks its own rows, and a paused row offers no Continue', () => {
  const items = [
    aTicket('itm_0000000000y1', 'yellow'),
    aTicket('itm_0000000000y2', 'yellow'),
    aTicket('itm_0000000000y3', 'yellow'),
    aTicket('itm_0000000000g1', 'green'),
    aTicket('itm_0000000000g2', 'green', { paused: { question: 'itm_0000000000q1' } }),
    aTicket('itm_0000000000g3', 'green'),
  ];
  const r = reads(items, { [repoKey(MINE)]: { coPilot: { to: 'itm_0000000000y2', from: 'itm_0000000000y1', at: AT } } });
  r.lanes.coPilots = { [repoKey(MINE)]: 'itm_0000000000y1' };

  const view = flat(ticketsView(r, { run: MINE }));

  assert.deepEqual(view.yellow.map(({ switch: swap }) => swap), [null, 'pending', 'locked'], 'held, lit, locked');
  assert.deepEqual(view.yellow.map(({ up, down }) => [up, down]), [[false, true], [true, true], [true, false]], 'a co-pilot switch locks no arrows');
  assert.deepEqual(view.green.map(({ switch: swap }) => swap), [null, null, 'idle'], 'in hand, paused, idle');
  assert.deepEqual(view, pageRows(r), 'the page draws the same rows');
});

test('a row built with no signed plan and a running right are on both clients', () => {
  const items = [aTicket('itm_0000000000r1', 'red'), aTicket('itm_0000000000g1', 'green')];
  const r = reads(items);
  r.lanes.records = [{ repo: repoKey(MINE), record: { ticket: 'itm_0000000000g1', slug: 'x', slices: [{ slice: 'S1', state: 'implementing' }] } }];
  r.lanes.rights = [{ id: 'a1b2c3d4e5f6', repo: MINE, state: 'fixing', cause: { kind: 'check', branch: 'ann-pilot', text: 'gate (ubuntu-latest)' } }];
  const pageOf = (each) => {
    const tabs = tabsOf(each.runs, each.items, each.agents, each.added, each.lanes);
    return renderStrips(tabFor(tabs, MINE), tabs, each.items);
  };

  const view = ticketsView(r, { run: MINE });
  const html = pageOf(r);

  assert.deepEqual(view.groups.flatMap(({ rows }) => rows.map(({ size }) => size)), ['sized at Gate 1', 'no signed plan']);
  assert.deepEqual(view.running, [{ id: 'a1b2c3d4e5f6', line: 'Self-right: fixing gate (ubuntu-latest) on ann-pilot' }]);
  assert.equal(html.match(/no signed plan/g)?.length, 1);
  assert.ok(html.indexOf('no signed plan') > html.indexOf('data-queue="green"'), 'on the green row');
  const at = html.indexOf(`<p class="self-right">${view.running[0].line}</p>`);
  assert.ok(at > 0 && at < html.indexOf('data-queue="red"'), 'the line, above the queues');
  assert.match(pageOf({ ...r, items: [] }), /<p class="self-right">.*no tickets/, 'and over an empty list');
});
