/**
 * archive-speed S9: a warm archive open pages without re-sorting or re-sectioning unchanged rows (spec 1, 6).
 *
 * Every test takes its own store directory; nothing here touches port 4321 or the real store. The rows are the
 * deck's own: tickets made by `postStored`, read back through `unscannedRows`.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const { unscannedRows } = await import('../archive.mjs');
const { archivePage } = await import('../archive-page.mjs');
const { archiveAsk } = await import('../view/archive.mjs');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const REPO = 'D:/work/alpha';

const closed = (title, at) =>
  postStored({
    kind: 'ticket',
    title,
    body: shapedTicketBody(title),
    repo: REPO,
    sliceCount: 3,
    state: 'green',
    postedAt: new Date(Date.now() - at - HOUR).toISOString(),
    resolvedAt: new Date(Date.now() - at).toISOString(),
  });

/** Local midnight's distance, so the run's time of day never moves a ticket into another day's section. */
const sinceMidnight = () => Date.now() - new Date().setHours(0, 0, 0, 0);

/** One ticket closed today, in the section served open, and three closed 40 days ago, in a closed month section. */
function seed() {
  closed('the ticket closed today', Math.min(HOUR, sinceMidnight() / 2));
  return ['the first old ticket', 'the second old ticket', 'the third old ticket'].map((title) => closed(title, 40 * DAY).id);
}

/** `rows` behind a counting stub: every property read of a row is tallied by its id. */
function counted(rows) {
  const reads = new Map();
  const stubbed = rows.map(
    (row) =>
      new Proxy(row, {
        get(target, key, receiver) {
          reads.set(target.id, (reads.get(target.id) ?? 0) + 1);
          return Reflect.get(target, key, receiver);
        },
      }),
  );
  return { stubbed, reads };
}

const readsOf = (reads, ids) => ids.reduce((sum, id) => sum + (reads.get(id) ?? 0), 0);

test('an unchanged ask reuses its sections', (t) => {
  tempDeck(t);
  const old = seed();
  const rows = unscannedRows();
  const now = Date.now();
  const asks = [{}, { q: 'ticket' }, { sort: 'title', asc: '1' }, { sort: 'title' }, { kind: 'tickets' }];
  // Each fresh page is made first, on an array of its own, so the stubbed array's asks follow one another.
  const fresh = asks.map((params) => archivePage(archiveAsk(params), [...rows], now));
  const { stubbed, reads } = counted(rows);

  asks.forEach((params, at) => {
    reads.clear();
    assert.deepEqual(archivePage(archiveAsk(params), stubbed, now), fresh[at], `the first ${JSON.stringify(params)} page`);
    assert.ok(readsOf(reads, old) > 0, `the first ${JSON.stringify(params)} page reads the closed section's rows`);
  });
  asks.forEach((params, at) => {
    reads.clear();
    const again = archivePage(archiveAsk(params), stubbed, now);
    assert.equal(readsOf(reads, old), 0, `a second ${JSON.stringify(params)} page sorts and sections nothing again`);
    assert.deepEqual(again, fresh[at], 'and is the page a fresh call makes');
  });
});

test('a new rows array or a new search recomputes', (t) => {
  tempDeck(t);
  seed();
  const now = Date.now();
  const ask = archiveAsk({});
  const before = unscannedRows();
  const today = (page) => page.days.find((day) => day.open);
  const first = today(archivePage(ask, before, now));

  // Closed this instant: any time ago would be yesterday just after local midnight.
  closed('a ticket closed since', 0);
  const after = unscannedRows();
  assert.notEqual(after, before, 'the store changed, so the source hands back a new rows array');
  // The fresh pages are made first, on arrays of their own, so every call on `after` below follows the one before.
  const freshPage = archivePage(ask, [...after], now);
  const freshSearch = archivePage(archiveAsk({ q: 'old ticket' }), [...after], now);
  // The next calendar day, not 24 hours on: the day the clocks go back holds 25.
  const nextDay = new Date(now).setDate(new Date(now).getDate() + 1);
  const freshTomorrow = archivePage(ask, [...after], nextDay);

  const page = archivePage(ask, after, now);
  assert.equal(today(page).count, first.count + 1, 'no stale count');
  assert.ok(today(page).rows.some((row) => row.title === 'a ticket closed since'));
  assert.deepEqual(page, freshPage, 'the page a fresh call makes');

  const searched = archivePage(archiveAsk({ q: 'OLD ticket ' }), after, now);
  assert.deepEqual(searched.days.map(({ count }) => count), [3], 'a new search counts only its matches');
  assert.deepEqual(searched, freshSearch);

  // A day later the same rows section against another today: today's section is no longer served open.
  const tomorrow = archivePage(ask, after, nextDay);
  assert.deepEqual(tomorrow, freshTomorrow, 'a new day recomputes');
  assert.ok(!tomorrow.days.some((day) => day.open && day.key === today(page).key));
});
