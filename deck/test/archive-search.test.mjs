/**
 * archive-speed S2 (spec 2; L1, A3, A4): search, the kind filter and sort run on the deck over every archived row,
 * before the rows are cut into sections, and match shown text (after the credential scan), never the raw.
 *
 * The 34,000-row fixture is S1's shape (`archive-sections.test.mjs`): `unscannedRows`' rows over seven months.
 * Nothing here reads a store.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

const { archivePage } = await import('../archive-page.mjs');
const { warmWithheld } = await import('../archive-withheld.mjs');

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 15, 15, 0, 0).getTime();
const ROWS = 34_000;

const ask = (over = {}) => ({ open: [], more: {}, q: '', kind: null, sort: 'date', asc: false, ...over });

/** Row `i` of a fixture whose strings all start `word`: spread a few minutes apart over 210 days. */
function row(i, word = 'memory') {
  return {
    kind: i % 3 === 0 ? 'usage' : 'memory',
    id: `${word}_${i}`,
    at: new Date(NOW - 60_000 - i * ((210 * DAY) / ROWS)).toISOString(),
    title: `${word} ${i}`,
    fields: [{ label: 'Body', value: `${word} body ${i}`, markdown: true }],
  };
}

const fixture = (word) => Array.from({ length: ROWS }, (_, i) => row(i, word));
const total = (days) => days.reduce((sum, day) => sum + day.count, 0);
const ids = (days) => days.flatMap((day) => day.rows.map((r) => r.id));

test('a search finds a row in a closed older section', () => {
  const rows = fixture();
  // About 45 days old: in a month section, which opens only when asked.
  const old = rows[7_300];
  old.fields = [{ label: 'Body', value: 'saw a Quokka by the shed' }];

  const { days } = archivePage(ask({ q: 'quokka' }), rows, NOW);

  assert.equal(total(days), 1, `one match over every row: ${days.map((d) => `${d.key}:${d.count}`)}`);
  const found = days.find((day) => day.count === 1);
  assert.match(found.key, /^\d{4}-\d{2}$/, 'a month section');
  assert.equal(found.open, false);
  assert.deepEqual(found.rows, [], 'closed, it serves no row');

  const opened = archivePage(ask({ q: 'quokka', open: [found.key] }), rows, NOW).days;
  assert.deepEqual(ids(opened), [old.id], 'served when opened');
});

test('a credential prefix finds nothing', () => {
  const rows = fixture();
  const token = `ghp_${'A1b2'.repeat(9)}`;
  rows[40].title = `deploy with ${token}`;
  rows[41].fields = [{ label: 'Env', value: `GH_TOKEN=${token}` }];

  for (const q of ['ghp_', 'ghp_A1b2', 'A1b2A1b2', 'deploy with']) {
    assert.equal(total(archivePage(ask({ q }), rows, NOW).days), 0, `"${q}" matches no withheld string`);
  }

  const { days } = archivePage(ask({ q: 'withheld' }), rows, NOW);
  assert.equal(total(days), 2, 'both withheld rows are found by what they show');
  const opened = archivePage(ask({ q: 'withheld', open: days.map((d) => d.key) }), rows, NOW).days;
  assert.deepEqual(ids(opened).sort(), [rows[40].id, rows[41].id].sort());
  assert.ok(!JSON.stringify(opened).includes('A1b2'), 'no served string holds the token');
});

test('kind and sort run over every row', () => {
  const rows = fixture();
  const all = archivePage(ask(), rows, NOW).days;
  const usage = archivePage(ask({ kind: 'usage', open: all.map((d) => d.key), more: {} }), rows, NOW).days;
  assert.equal(total(usage), Math.ceil(ROWS / 3), 'every usage row is counted, every other row is not');
  assert.ok(usage.length > 6, 'in every section');
  for (const day of usage) {
    assert.ok(day.rows.length > 0, day.key);
    assert.deepEqual([...new Set(day.rows.map((r) => r.kind))], ['usage'], day.key);
  }

  // One day of four rows and an older one of two, whose order is known without the code.
  const at = (daysAgo, minute) => new Date(NOW - daysAgo * DAY - minute * 60_000).toISOString();
  const small = [
    { kind: 'memory', id: 'b', at: at(0, 1), title: 'banana', fields: [] },
    { kind: 'usage', id: 'a', at: at(0, 2), title: 'Apple', fields: [] },
    { kind: 'ticket', id: 'd', at: at(0, 3), title: 'date', fields: [] },
    { kind: 'chat', id: 'c', at: at(0, 4), title: 'cherry', fields: [] },
    { kind: 'memory', id: 'y', at: at(2, 1), title: 'yew', fields: [] },
    { kind: 'memory', id: 'x', at: at(2, 2), title: 'xylem', fields: [] },
  ];
  const keys = archivePage(ask(), small, NOW).days.map((d) => d.key);
  assert.equal(keys.length, 2);
  const page = (over) =>
    archivePage(ask({ open: keys, ...over }), small, NOW).days.map((d) => [d.key, d.rows.map((r) => r.id)]);

  assert.deepEqual(page({ sort: 'title', asc: true }), [[keys[0], ['a', 'b', 'c', 'd']], [keys[1], ['x', 'y']]]);
  assert.deepEqual(page({ sort: 'title', asc: false }), [[keys[0], ['d', 'c', 'b', 'a']], [keys[1], ['y', 'x']]]);
  assert.deepEqual(page({ sort: 'kind', asc: true }).map(([, r]) => r)[0], ['c', 'b', 'd', 'a']);
  assert.deepEqual(page({ sort: 'date', asc: false }), [[keys[0], ['b', 'a', 'd', 'c']], [keys[1], ['y', 'x']]]);
  assert.deepEqual(
    page({ sort: 'date', asc: true }),
    [[keys[1], ['x', 'y']], [keys[0], ['c', 'd', 'a', 'b']]],
    'date also orders the sections',
  );
});

test('warming makes search fast', async () => {
  // Strings of their own, so nothing earlier in this file has scanned them.
  const rows = fixture('warmed');
  await warmWithheld(rows);

  const started = performance.now();
  const { days } = archivePage(ask({ q: 'body 3333' }), rows, NOW);
  const ms = performance.now() - started;

  assert.ok(total(days) >= 1, 'the search found its row');
  assert.ok(ms < 500, `a warm search over ${ROWS} rows took ${ms.toFixed(0)} ms`);
});

test('a second warm of the same rows scans nothing', async () => {
  let reads = 0;
  const rows = [{ kind: 'run', id: 'once', at: null, get title() { reads += 1; return 'warmed once'; }, fields: [] }];
  await warmWithheld(rows);
  const first = reads;
  await warmWithheld(rows);
  assert.equal(first, 1, 'the first warm read the row');
  assert.equal(reads, first, 'the second warm of the same array read nothing');
});
