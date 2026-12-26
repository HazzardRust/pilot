/**
 * rune-deck-ui S12 (spec 2): the Status region as data. Its rows are the ones the HTML table draws for the
 * same record, and a `ticket` naming no held lane is dropped, never echoed. Every test owns its fixtures.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { registered } from '../testUtils.mjs';

const { statusView } = await import('../view/status.mjs');
const { viewOf } = await import('../view/index.mjs');
const { renderStrips } = await import('../ui/render-rail.mjs');
const { tabFor, tabsOf } = await import('../tabs.mjs');
const { repoKey } = await import('../runs.mjs');

const MINE = path.join('D:', 'work', 'pilot');
const AT = '2026-10-15T10:00:00.000Z';

const aTicket = (id, state, over = {}) => ({ id, kind: 'ticket', state, title: `ticket ${id}`, body: '', repo: MINE, postedAt: AT, replies: [], ...over });
const aRun = () => registered({ id: 'run_000000000001', repo: MINE, name: 'pilot', pid: process.pid, startedAt: AT, slices: [] });

const red = aTicket('itm_0000000000c1', 'red', { live: true, title: 'Plan the kettle' });
const yellow = aTicket('itm_0000000000c2', 'yellow', { title: 'Build the kettle' });
const green = aTicket('itm_0000000000c3', 'green', { live: true, title: 'Ship the kettle' });
/** A question the user owes on the yellow record's first slice: its row's `Yours` link. */
const asked = { id: 'itm_0000000000q1', kind: 'question', title: 'Which port?', body: 'A or B', repo: MINE, slice: 'S1 the yellow slice', postedAt: AT, replies: [], options: ['A', 'B'] };

const records = [
  {
    slug: 'build',
    ticket: yellow.id,
    slices: [
      { slice: 'S1 the yellow slice', state: 'implementing', branch: 'slice/s1', pr: 7 },
      { slice: 'S2 the second', state: 'planned', after: ['S1 the yellow slice'] },
    ],
  },
  { slug: 'ship', ticket: green.id, slices: [{ slice: 'S1 the green slice', state: 'merged' }] },
];

const reads = (items = [red, yellow, green, asked]) => ({
  seq: 1,
  items,
  runs: [aRun()],
  numbers: {},
  agents: {},
  added: [],
  lanes: { coPilots: { [repoKey(MINE)]: yellow.id }, switches: {}, records: records.map((record) => ({ repo: repoKey(MINE), record })) },
  held: [],
  alerts: {},
});

/** What the HTML Status table draws for `ticket`: each row's slice, state and Yours link. */
const pageRows = (ticket) => {
  const r = reads();
  const tab = tabFor(tabsOf(r.runs, r.items, r.agents, r.added, r.lanes), MINE);
  const html = renderStrips(tab, [tab], r.items, { ticket }).split('<tbody>')[1].split('</tbody>')[0];
  return [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row]) => {
    const [slice, state, yours] = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(([, cell]) => cell.replace(/<div class="detail">.*?<\/div>/, ''));
    return { slice, state, href: yours.match(/href="([^"]*)"/)?.[1], yours: yours.match(/>([^<]*)<\/a>/)?.[1] };
  });
};

test('the rows are the page\'s', () => {
  const { rows } = statusView(reads(), { run: MINE, ticket: yellow.id });

  const drawn = rows.map(({ slice, state, href, yours }) => ({ slice, state, href, yours }));
  assert.deepEqual(drawn, pageRows(yellow.id));
  assert.equal(rows[0].href, `/thread/${asked.id}`, 'the Yours link is the thread');
  assert.deepEqual(rows[0], { slice: 'S1 the yellow slice', state: 'implementing', branch: 'slice/s1', pr: 7, href: `/thread/${asked.id}`, yours: 'Which port?', kind: 'question', after: [] });
  assert.deepEqual(rows[1].after, ['S1 the yellow slice']);
});

/** `HH:MM` on this machine's clock, as the heading reads a stamp. */
const hhmm = (stamp) => new Date(stamp).toTimeString().slice(0, 5);

test('the table is headed as the page heads it: the name, then the hour it started', () => {
  const view = statusView(reads(), { run: MINE, ticket: yellow.id });
  const r = reads();
  const tab = tabFor(tabsOf(r.runs, r.items, r.agents, r.added, r.lanes), MINE);
  const page = renderStrips(tab, [tab], r.items, { ticket: yellow.id }).split('<section class="run-status">')[1];

  assert.equal(view.heading, page.match(/<span class="run"[^>]*>([^<]*)<\/span>/)[1]);
  assert.match(page, /<span class="who"> · started <time datetime="2026-10-15T10:00:00.000Z">/);
  assert.equal(view.started, hhmm(AT));
  assert.match(view.started, /^\d\d:\d\d$/);
  assert.equal(statusView(reads(), { run: MINE, ticket: red.id }).heading, undefined, 'no table, no heading');
});

test('the selector lists the held lanes with the chosen one marked', () => {
  const { tickets } = statusView(reads(), { run: MINE, ticket: green.id });

  assert.deepEqual(
    tickets.map(({ id, lane, chosen }) => ({ id, lane, chosen })),
    [
      { id: yellow.id, lane: 'implementing', chosen: false },
      { id: green.id, lane: 'concluding', chosen: true },
      { id: red.id, lane: 'planning', chosen: false },
    ],
  );
  assert.deepEqual(statusView(reads(), { run: MINE, ticket: green.id }).rows.map((row) => row.slice), ['S1 the green slice']);
});

test('a foreign ticket id is dropped', () => {
  const bogus = 'itm_bogus"><script>x</script>';
  const queued = aTicket('itm_0000000000c9', 'red');

  for (const ticket of [bogus, queued.id, null]) {
    const view = statusView(reads([red, yellow, green, queued, asked]), { run: MINE, ticket });
    assert.deepEqual(view.rows.map((row) => row.slice), ['S1 the yellow slice', 'S2 the second'], 'the default lane, implementing');
    assert.deepEqual(view.tickets.filter((one) => one.chosen).map((one) => one.id), [yellow.id]);
    assert.ok(!JSON.stringify(view).includes('bogus'), 'the unvalidated id is nowhere in the view');
  }
});

test('one held lane has no selector', () => {
  const lone = reads([yellow, aTicket('itm_0000000000d2', 'red')]);

  assert.deepEqual(statusView(lone, { run: MINE }).tickets, []);
  assert.deepEqual(statusView(lone, { run: MINE }).rows.map((row) => row.slice), ['S1 the yellow slice', 'S2 the second']);
});

test('a held ticket with no record has no rows', () => {
  assert.deepEqual(statusView(reads(), { run: MINE, ticket: red.id }).rows, []);
});

// rune-panes S2 (spec 1c): a held ticket with no record is flagged, so the window says "no parts table yet".
test('a held ticket with no record is flagged, on its deck and under its overview group', () => {
  const heldOnly = { ...reads([red]), lanes: { coPilots: {}, switches: {}, records: [] } };
  const kettle = { ...aRun(), id: 'run_000000000002', repo: THEIRS, name: 'kettle', slices: [{ slice: 'S1 brew', state: 'merged' }] };
  const both = { ...heldOnly, runs: [...heldOnly.runs, kettle] };

  assert.equal(statusView(heldOnly, { run: MINE }).held, true, 'the deck tab');
  assert.equal(statusView(both, { run: THEIRS }).held, undefined, 'a tab with no ticket');
  const groups = statusView(both, {}).groups;
  assert.deepEqual(
    groups.map(({ tab, held }) => ({ tab, held })),
    [
      { tab: 'pilot', held: true },
      { tab: 'kettle', held: undefined },
    ],
  );
  assert.equal(statusView(reads(), { run: MINE, ticket: yellow.id }).held, undefined, 'a held ticket with a record');
});

test('the region is the view\'s status', () => {
  const view = viewOf(reads(), { screen: 'home', run: MINE, ticket: green.id });

  assert.deepEqual(view.regions.status, statusView(reads(), { run: MINE, ticket: green.id }));
});

test('a run naming no tab has no table, and no run named takes the landing tab', () => {
  assert.deepEqual(statusView(reads(), { run: path.join('D:', 'work', 'elsewhere') }), { tickets: [], rows: [] });

  const landed = statusView(reads(), {});

  assert.deepEqual(landed.rows.map((row) => row.slice), ['S1 the yellow slice', 'S2 the second']);
});

// rune-deck-ui S22 (spec 13): the overview draws one table per tab, as the page's overview does.
const THEIRS = path.join('D:', 'work', 'kettle');

/** Two decks, both live, so no tab is the landing one: this repo's held record, and a run elsewhere that posted a table. */
const twoDecks = () => {
  const r = reads();
  const posted = { ...aRun(), id: 'run_000000000002', repo: THEIRS, name: 'kettle', slices: [{ slice: 'S1 brew', state: 'merged' }, { slice: 'S2 pour', state: 'doing', after: 'S1 brew' }] };
  return { ...r, runs: [...r.runs, posted] };
};

/** What the page's overview draws: each tab's section name, and the slice, state and Yours link of its rows. */
const overviewTables = (r) => {
  const tabs = tabsOf(r.runs, r.items, r.agents, r.added, r.lanes);
  return renderStrips(null, tabs, r.items)
    .split('data-live="status"')[1]
    .split('data-live="agents"')[0]
    .split('<details class="run-section"')
    .slice(1)
    .map((section) => ({
      tab: section.match(/data-section="([^"]*)"/)[1],
      rows: [...(section.split('<tbody>')[1]?.split('</tbody>')[0] ?? '').matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row]) => {
        const [slice, state, yours] = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(([, cell]) => cell.replace(/<div class="detail">.*?<\/div>/, ''));
        return { slice, state, href: yours.match(/href="([^"]*)"/)?.[1] };
      }),
    }));
};

test('the overview\'s tables are the page\'s', () => {
  const view = statusView(twoDecks(), {});

  const drawn = view.groups.map(({ tab, rows }) => ({ tab, rows: rows.map(({ slice, state, href }) => ({ slice, state, href })) }));
  const page = overviewTables(twoDecks());
  assert.equal(page.length, 2, 'the page draws a table for each deck');
  assert.deepEqual(drawn, page);
  assert.deepEqual(view.groups.map((group) => group.tickets), [[], []], 'the overview has no selector (A6)');
  assert.deepEqual(view.rows, [], 'no single table beside the groups');
});

test('an empty run is the overview too: one table per tab, as the page\'s `/?run=` draws', () => {
  const view = statusView(twoDecks(), { run: '' });

  const drawn = view.groups.map(({ tab, rows }) => ({ tab, rows: rows.map(({ slice, state, href }) => ({ slice, state, href })) }));
  assert.equal(drawn.length, 2);
  assert.deepEqual(drawn, overviewTables(twoDecks()));
});

test('a deck tab keeps one table', () => {
  const view = statusView(twoDecks(), { run: THEIRS });

  assert.deepEqual(view, {
    tickets: [],
    rows: [{ slice: 'S1 brew', state: 'merged', after: [] }, { slice: 'S2 pour', state: 'doing', after: ['S1 brew'] }],
    heading: 'kettle',
    started: hhmm(AT),
  });
});

test('a State cell sends the link ranges the page draws, as UTF-8 byte offsets (spec 1b, L7)', () => {
  const linked = 'see HTTPS://a.b/c?d=1), then é http://x';
  const posted = { ...aRun(), slices: [{ slice: 'S1', state: linked }, { slice: 'S2', state: 'file:///C:/x and mailto:a@b.c' }] };
  const bare = { ...reads([]), runs: [posted], lanes: { coPilots: {}, switches: {}, records: [] } };

  const { rows } = statusView(bare, { run: MINE });

  assert.deepEqual(rows[0].links, [{ start: 4, end: 21 }, { start: 32, end: 40 }]);
  const bytes = Buffer.from(linked);
  const urls = rows[0].links.map(({ start, end }) => bytes.subarray(start, end).toString());
  const tab = tabFor(tabsOf(bare.runs, bare.items, bare.agents, bare.added, bare.lanes), MINE);
  const page = [...renderStrips(tab, [tab], []).matchAll(/<a [^>]*>(https?:[^<]*)<\/a>/gi)].map(([, url]) => url);
  assert.deepEqual(urls, page, 'the ranges cut the URLs the page links');
  assert.equal(rows[1].links, undefined, 'no http(s) URL, no links');
});

test('with no held lane the newest run that posted a table is drawn', () => {
  const posted = { ...aRun(), slices: [{ slice: 'S1 posted', state: 'doing', after: 'S0' }, { slice: 'S2 next', state: '' }] };
  const bare = { ...reads([]), runs: [aRun(), posted], lanes: { coPilots: {}, switches: {}, records: [] } };

  const { tickets, rows } = statusView(bare, { run: MINE });

  assert.deepEqual(tickets, []);
  assert.deepEqual(rows.map(({ slice, state, after }) => ({ slice, state, after })), [
    { slice: 'S1 posted', state: 'doing', after: ['S0'] },
    { slice: 'S2 next', state: '', after: [] },
  ]);
});

// --- run-facts S2: what the tools recorded, with its age (spec 3, 6) ---

const NOW = Date.parse('2026-10-15T12:00:00.000Z');
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
/** The yellow ticket's record as the tools leave it: all five kinds of fact. */
const recorded = {
  slug: 'build',
  ticket: yellow.id,
  note: { text: 'the <lid> first', at: ago(3) },
  slices: [
    { slice: 'S1 the yellow slice', state: 'implementing', at: ago(12), branch: 'slice/s1' },
    { slice: 'S2 the second', state: 'planned', at: ago(30), after: ['S1 the yellow slice'] },
    { slice: 'S3 from before', state: 'planned' },
  ],
  agents: [
    { id: 'a1', agent: 'implementer', slice: 'S1', start: ago(20) },
    { id: 'a2', agent: 'typescript-reviewer', slice: 'S1', start: ago(9), end: ago(5) },
    { agent: 'implementer', slice: 'S9', start: ago(90) },
  ],
  tests: [{ where: 'ci', branch: 'slice/s1', exit: 1, at: ago(6) }],
};
const withFacts = () => {
  const r = reads();
  const heard = { a1: ago(14), a2: ago(6) };
  return { ...r, lanes: { ...r.lanes, heardAt: (id) => heard[id], records: [{ repo: repoKey(MINE), record: recorded }] } };
};

test('a waiting part shows its age and reason', () => {
  const { rows } = statusView(withFacts(), { run: MINE, ticket: yellow.id }, NOW);
  assert.deepEqual(rows.map((row) => row.detail), ['12 mins ago', '30 mins ago · waits for S1 (implementing)', undefined]);
  const old = statusView(reads(), { run: MINE, ticket: green.id }, NOW);
  assert.equal(old.rows[0].detail, undefined, 'a record from before has no ages');
  assert.equal(old.facts, undefined);
});

test('a quiet agent is never called ended', () => {
  const facts = [
    'Note: the <lid> first (3 mins ago)',
    'implementer S1: started 20 mins ago, last heard 14 mins ago, no stop recorded',
    'Last red check: ci on slice/s1, 6 mins ago',
  ];
  assert.deepEqual(statusView(withFacts(), { run: MINE, ticket: yellow.id }, NOW).facts, facts, 'the stopped agent is history, and one nobody saw is not listed');
  assert.deepEqual(statusView(withFacts(), { run: '' }, NOW).groups[0].facts, facts, 'under its table on the overview too');
});

test('a long list of agents with no stop is cut and counted', () => {
  const r = withFacts();
  const agents = Array.from({ length: 11 }, (_, n) => ({ id: `b${n}`, agent: 'implementer', start: ago(50 - n) }));
  r.lanes.records = [{ repo: repoKey(MINE), record: { ...recorded, agents } }];
  const { facts } = statusView(r, { run: MINE, ticket: yellow.id }, NOW);
  assert.equal(facts.filter((line) => line.startsWith('implementer')).length, 8);
  assert.ok(facts.includes('3 more agents with no stop recorded'));
});

test('the page says the same as the window, escaped', () => {
  const r = withFacts();
  const tab = tabFor(tabsOf(r.runs, r.items, r.agents, r.added, r.lanes), MINE);
  const html = renderStrips(tab, [tab], r.items, { ticket: yellow.id });
  const status = html.slice(html.indexOf('<table class="slices">'), html.indexOf('</section>'));
  const words = status.replace(/<time[^>]*>[^<]*<\/time>/g, 'AGE').replace(/<[^>]*>/g, '|');
  assert.match(words, /AGE · waits for S1 \(implementing\)/);
  assert.match(words, /Note: the &lt;lid&gt; first \(AGE\)/);
  assert.match(words, /implementer S1: started AGE, last heard AGE, no stop recorded/);
  assert.match(words, /Last red check: ci on slice\/s1, AGE/);
  assert.doesNotMatch(html, /<lid>/);
});
