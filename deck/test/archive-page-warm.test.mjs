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

/** One ticket closed today, in the section served open, and three closed 40 days ago, in a closed month section. */
function seed() {
  // Pinned to local midnight, so the run's time of day never moves a ticket into another day's section.
  const sinceMidnight = Date.now() - new Date().setHours(0, 0, 0, 0);
  closed('the ticket closed today', Math.min(HOUR, sinceMidnight / 2));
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
  const { stubbed, reads } = counted(rows);

  for (const params of [{}, { q: 'ticket' }, { sort: 'title', asc: '1' }]) {
    reads.clear();
    archivePage(archiveAsk(params), stubbed, now);
    assert.ok(readsOf(reads, old) > 0, `the first ${JSON.stringify(params)} page reads the closed section's rows`);

    reads.clear();
    const again = archivePage(archiveAsk(params), stubbed, now);
    assert.equal(readsOf(reads, old), 0, `a second ${JSON.stringify(params)} page sorts and sections nothing again`);
    assert.deepEqual(again, archivePage(archiveAsk(params), [...rows], now), 'and is the page a fresh call makes');
  }
});

test('a new rows array or a new search recomputes', (t) => {
  tempDeck(t);
  seed();
  const now = Date.now();
  const ask = archiveAsk({});
  const before = unscannedRows();
  const today = (page) => page.days.find((day) => day.open);
  const first = today(archivePage(ask, before, now));

  closed('a ticket closed since', HOUR / 2);
  const after = unscannedRows();
  assert.notEqual(after, before, 'the store changed, so the source hands back a new rows array');
  const page = archivePage(ask, after, now);
  assert.equal(today(page).count, first.count + 1, 'no stale count');
  assert.ok(today(page).rows.some((row) => row.title === 'a ticket closed since'));
  assert.deepEqual(page, archivePage(ask, [...after], now), 'the page a fresh call makes');

  const searched = archivePage(archiveAsk({ q: 'OLD ticket ' }), after, now);
  assert.deepEqual(searched.days.map(({ count }) => count), [3], 'a new search counts only its matches');
  assert.deepEqual(searched, archivePage(archiveAsk({ q: 'old ticket' }), [...after], now));

  // A day later the same rows section against another today: yesterday's section is no longer served open.
  const tomorrow = archivePage(ask, after, now + DAY);
  assert.deepEqual(tomorrow, archivePage(ask, [...after], now + DAY), 'a new day recomputes');
  assert.ok(!tomorrow.days.some((day) => day.open && day.key === today(page).key));
});
