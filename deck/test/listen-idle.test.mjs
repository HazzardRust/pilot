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

const items = [
  { id: 'itm_a', repo: REPO, postedAt: '2026-11-29T09:00:00.000Z', replies: [{ from: 'user', text: 'hi', repliedAt: '2026-11-29T10:30:00.000Z' }] },
  { id: 'itm_b', repo: REPO, postedAt: '2026-11-29T10:00:00.000Z' },
  // Another repository's newer activity does not count here.
  { id: 'itm_c', repo: OTHER, postedAt: '2026-11-29T11:50:00.000Z' },
];

test('the let-go time follows the newest activity', () => {
  const idle = listenIdleOf(items, REPO, { limitMs: LIMIT, live: false });
  assert.deepEqual(idle, { idle: true, since: '2026-11-29T10:30:00.000Z', letGoAt: '2026-11-29T11:30:00.000Z', limitMinutes: 60, wakes: [] });

  const resolved = items.map((item) => (item.id === 'itm_b' ? { ...item, resolvedAt: '2026-11-29T11:15:00.000Z' } : item));
  const moved = listenIdleOf(resolved, REPO, { limitMs: 2 * 60_000, live: false });
  assert.equal(moved.since, '2026-11-29T11:15:00.000Z');
  assert.equal(moved.letGoAt, '2026-11-29T11:17:00.000Z');
  assert.equal(moved.limitMinutes, 2);
});

test('a repository with no readable activity has no let-go time', () => {
  const unreadable = [{ id: 'itm_x', repo: REPO, postedAt: 'not a time', replies: [null, { repliedAt: 42 }] }];
  assert.deepEqual(listenIdleOf(unreadable, REPO, { limitMs: LIMIT, live: false }), { idle: true, since: null, letGoAt: null, limitMinutes: 60, wakes: [] });
  assert.deepEqual(listenIdleOf([], REPO, { limitMs: LIMIT, live: false }), { idle: true, since: null, letGoAt: null, limitMinutes: 60, wakes: [] });
});

test('a live run is not idle', () => {
  assert.deepEqual(listenIdleOf(items, REPO, { limitMs: LIMIT, live: true }), {
    idle: false, since: '2026-11-29T10:30:00.000Z', letGoAt: null, limitMinutes: 60, wakes: [],
  });
});

// idle-session-start spec 1-4 (ADR 0240): a session's start in the repository is activity on the idle clock.
const replay = [{ id: 'itm_r', repo: REPO, postedAt: '2026-12-02T02:10:00.000Z', resolvedAt: '2026-12-02T03:00:00.000Z' }];

test('a session start holds the let-go', () => {
  const runs = [{ id: 'run_a', repo: REPO, pid: 4242, startedAt: '2026-12-02T04:21:26.000Z' }];
  const idle = listenIdleOf(replay, REPO, { limitMs: LIMIT, live: false, runs });
  assert.equal(idle.since, '2026-12-02T04:21:26.000Z');
  assert.equal(idle.letGoAt, '2026-12-02T05:21:26.000Z');
});

test("another repo's run or an unreadable start moves nothing", () => {
  const runs = [
    { id: 'run_o', repo: OTHER, pid: 1, startedAt: '2026-12-02T04:21:26.000Z' },
    { id: 'run_x', repo: REPO, pid: 2, startedAt: 'not a time' },
    { id: 'run_n', repo: REPO, pid: 3, startedAt: 1764649286000 },
    { id: 'run_m', repo: REPO, pid: 4 },
    null,
  ];
  const idle = listenIdleOf(replay, REPO, { limitMs: LIMIT, live: false, runs });
  assert.equal(idle.since, '2026-12-02T03:00:00.000Z');
  assert.equal(idle.letGoAt, '2026-12-02T04:00:00.000Z');
  // Runs absent or not an array: the items alone, as before.
  assert.equal(listenIdleOf(replay, REPO, { limitMs: LIMIT, live: false, runs: 'runs' }).letGoAt, '2026-12-02T04:00:00.000Z');
  // A run alone, with no readable item, still gives the repository its clock.
  const alone = listenIdleOf([], REPO, { limitMs: LIMIT, live: false, runs: [{ repo: REPO, startedAt: '2026-12-02T04:21:26.000Z' }] });
  assert.equal(alone.letGoAt, '2026-12-02T05:21:26.000Z');
});

test('the real hour is unchanged', () => {
  const runs = [{ id: 'run_old', repo: REPO, pid: 4242, startedAt: '2026-12-02T01:00:00.000Z' }];
  const idle = listenIdleOf(replay, REPO, { limitMs: LIMIT, live: false, runs });
  assert.equal(idle.since, '2026-12-02T03:00:00.000Z');
  assert.equal(idle.letGoAt, '2026-12-02T04:00:00.000Z');
  assert.ok(Date.parse(idle.letGoAt) < Date.parse('2026-12-02T04:21:26.000Z'), 'already past at the session start');
});

for (const [text, minutes] of [['2', 2], [' 5 ', 5], [undefined, 60], ['', 60], ['0', 60], ['-3', 60], ['1.5', 60], ['abc', 60], ['0x10', 60], ['9007199254740991', 60]]) {
  test(`PILOT_IDLE_MINUTES ${JSON.stringify(text)} is a limit of ${minutes} minutes`, () => {
    assert.equal(idleLimitMinutesOf(text === undefined ? {} : { PILOT_IDLE_MINUTES: text }), minutes);
  });
}
