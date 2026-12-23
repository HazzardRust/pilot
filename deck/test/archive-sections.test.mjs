/**
 * archive-speed S1 (spec 1; L1, A1): the archive page serves every section's heading and count, and rows only for
 * the sections the window has open, 100 each unless Show more asked for more, every served row through the scan.
 *
 * The rows are `unscannedRows`' shape (kind, id, at, title, fields), 34,000 of them over seven months, as the live
 * store held at the ticket (itm_6f474cbd3bed). Nothing here reads a store.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

const { archivePage } = await import('../archive-page.mjs');

const DAY = 24 * 60 * 60 * 1000;
// Mid-afternoon local time, so a row an hour or two old stays in today's section.
const NOW = new Date(2026, 11, 15, 15, 0, 0).getTime();
const TODAY = new Date(NOW).toLocaleDateString('sv-SE');
const TODAYS = 150;
const ROWS = 34_000;

const ask = (over = {}) => ({ open: [], more: {}, q: '', kind: null, sort: 'date', asc: false, ...over });

/** Row `i`: the first `TODAYS` within today's last hours, the rest spread a few minutes apart over 210 days. */
function row(i) {
  const at = i < TODAYS ? NOW - (i + 1) * 60_000 : NOW - DAY - (i - TODAYS) * ((210 * DAY) / (ROWS - TODAYS));
  return {
    kind: 'memory',
    id: `mem_${i}`,
    at: new Date(at).toISOString(),
    title: `memory ${i}`,
    fields: [{ label: 'Body', value: `body ${i}`, markdown: true }],
  };
}

const fixture = () => Array.from({ length: ROWS }, (_, i) => row(i));

test('a closed section is a heading and a count', () => {
  const { days } = archivePage(ask(), fixture(), NOW);

  assert.equal(days.reduce((sum, day) => sum + day.count, 0), ROWS, 'every row is counted under a heading');
  const today = days.find((day) => day.key === TODAY);
  assert.equal(today.open, true, 'today opens unasked');
  assert.equal(today.count, TODAYS);
  assert.equal(today.rows.length, 100, 'at most 100 rows of an open section');
  assert.equal(today.more, TODAYS - 100, 'and the rest is more');
  assert.deepEqual(today.rows.slice(0, 2).map((r) => r.id), ['mem_0', 'mem_1'], 'newest first');
  const closed = days.filter((day) => day.key !== TODAY);
  assert.ok(closed.length > 6, `older days and months: ${closed.map((day) => day.key)}`);
  for (const day of closed) {
    assert.equal(day.open, false, day.key);
    assert.ok(day.count > 0, `${day.key} has a count`);
    assert.deepEqual(day.rows, [], `${day.key} serves no row`);
    assert.equal(typeof day.heading, 'string');
  }
  assert.ok(JSON.stringify(days).length < 1_000_000, 'the page is under 1 MB');
});

test('Show more widens one section', () => {
  const rows = fixture();
  const month = archivePage(ask(), rows, NOW).days.find((day) => day.count > 300 && /^\d{4}-\d{2}$/.test(day.key));
  assert.ok(month, 'a month section of more than 300 rows');

  const { days } = archivePage(ask({ open: [TODAY, month.key], more: { [month.key]: 200 } }), rows, NOW);

  const widened = days.find((day) => day.key === month.key);
  assert.equal(widened.open, true);
  assert.equal(widened.rows.length, 200, 'the asked section serves 200');
  assert.equal(widened.more, month.count - 200);
  assert.equal(days.find((day) => day.key === TODAY).rows.length, 100, 'today keeps its 100');
  assert.deepEqual(
    days.filter((day) => ![TODAY, month.key].includes(day.key) && day.rows.length > 0).map((day) => day.key),
    [],
    'no other section serves a row',
  );

  const unopened = archivePage(ask({ more: { [month.key]: 200 } }), rows, NOW).days.find((day) => day.key === month.key);
  assert.deepEqual(unopened.rows, [], 'more alone opens nothing');
});

test('only served rows are scanned', () => {
  const key = `sk-${'a'.repeat(40)}`;
  const read = new Set();
  const rows = fixture().map((r, i) => {
    const title = i === 3 ? `deploy with ${key}` : r.title;
    // A counting stub of what reaches the scan: every row's title is read only to be scanned and served.
    return Object.defineProperty({ ...r }, 'title', {
      enumerable: true,
      get() {
        read.add(r.id);
        return title;
      },
    });
  });

  const { days } = archivePage(ask(), rows, NOW);

  const served = days.flatMap((day) => day.rows);
  assert.equal(served.length, 100);
  assert.equal(served.find((r) => r.id === 'mem_3').title, '<withheld: credential>');
  assert.ok(!JSON.stringify(days).includes('sk-aaaa'), 'no served string holds the key');
  assert.deepEqual([...read].sort(), served.map((r) => r.id).sort(), 'the scan saw the served rows alone');
});
