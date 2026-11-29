/**
 * idle-listen S1, spec 1, 3; L2, L3.
 *
 * `listenIdleOf` is the one idle rule: an idle repository's let-go time is its newest activity (a posting, a reply or
 * a resolve) plus the idle limit, and a live run is never idle.
 */

import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { idleLimitMinutesOf, listenIdleOf } from '../listen-idle.mjs';

const REPO = path.resolve('D:/work/pilot');
const OTHER = path.resolve('D:/work/other');
const LIMIT = 60 * 60_000;
const NOW = Date.parse('2026-11-29T12:00:00.000Z');

const items = [
  { id: 'itm_a', repo: REPO, postedAt: '2026-11-29T09:00:00.000Z', replies: [{ from: 'user', text: 'hi', repliedAt: '2026-11-29T10:30:00.000Z' }] },
  { id: 'itm_b', repo: REPO, postedAt: '2026-11-29T10:00:00.000Z' },
  // Another repository's newer activity does not count here.
  { id: 'itm_c', repo: OTHER, postedAt: '2026-11-29T11:50:00.000Z' },
];

test('the let-go time follows the newest activity', () => {
  const idle = listenIdleOf(items, REPO, NOW, { limitMs: LIMIT, live: false });
  assert.deepEqual(idle, { idle: true, since: '2026-11-29T10:30:00.000Z', letGoAt: '2026-11-29T11:30:00.000Z', limitMinutes: 60, wakes: [] });

  const resolved = items.map((item) => (item.id === 'itm_b' ? { ...item, resolvedAt: '2026-11-29T11:15:00.000Z' } : item));
  const moved = listenIdleOf(resolved, REPO, NOW, { limitMs: 2 * 60_000, live: false });
  assert.equal(moved.since, '2026-11-29T11:15:00.000Z');
  assert.equal(moved.letGoAt, '2026-11-29T11:17:00.000Z');
  assert.equal(moved.limitMinutes, 2);
});

test('a repository with no readable activity has no let-go time', () => {
  const unreadable = [{ id: 'itm_x', repo: REPO, postedAt: 'not a time', replies: [null, { repliedAt: 42 }] }];
  assert.deepEqual(listenIdleOf(unreadable, REPO, NOW, { limitMs: LIMIT, live: false }), { idle: true, since: null, letGoAt: null, limitMinutes: 60, wakes: [] });
  assert.deepEqual(listenIdleOf([], REPO, NOW, { limitMs: LIMIT, live: false }), { idle: true, since: null, letGoAt: null, limitMinutes: 60, wakes: [] });
});

test('a live run is not idle', () => {
  assert.deepEqual(listenIdleOf(items, REPO, NOW, { limitMs: LIMIT, live: true }), {
    idle: false, since: '2026-11-29T10:30:00.000Z', letGoAt: null, limitMinutes: 60, wakes: [],
  });
});

for (const [text, minutes] of [['2', 2], [' 5 ', 5], [undefined, 60], ['', 60], ['0', 60], ['-3', 60], ['1.5', 60], ['abc', 60], ['0x10', 60], ['9007199254740991', 60]]) {
  test(`PILOT_IDLE_MINUTES ${JSON.stringify(text)} is a limit of ${minutes} minutes`, () => {
    assert.equal(idleLimitMinutesOf(text === undefined ? {} : { PILOT_IDLE_MINUTES: text }), minutes);
  });
}
