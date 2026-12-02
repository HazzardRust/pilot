/**
 * idle-session-start S1, spec 1-4 (ADR 0240, amending ADR 0234 L3).
 *
 * `idleRecordOf` reads the store's runs: a session that registers in a long-idle repository is activity on its idle
 * clock, so its first wait listens a full limit. A rejoin (the same session key registering again) keeps the row's
 * `startedAt`, so a reconnect does not restart the clock.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { tempDeck } from '../testUtils.mjs';

const { registerRun } = await import('../store.mjs');
const { idleRecordOf } = await import('../listen-idle.mjs');

const REPO = 'D:\\work\\alpha';
const HOUR = 60 * 60_000;

// The 2026-12-02 replay: the repository's newest item stamp, hours before the session opened.
const items = [{ id: 'itm_r', repo: REPO, postedAt: '2026-12-02T02:10:00.000Z', resolvedAt: '2026-12-02T03:00:00.000Z' }];

test('a session registered in a long-idle repository is its newest activity', (t) => {
  tempDeck(t);
  const run = registerRun({ repo: REPO, pid: process.pid, session: 'key-one' });

  const { idle } = idleRecordOf(items, REPO, null);
  assert.equal(idle.idle, true);
  assert.equal(idle.since, run.startedAt);
  assert.equal(idle.letGoAt, new Date(Date.parse(run.startedAt) + HOUR).toISOString());
  assert.ok(Date.parse(idle.letGoAt) > Date.now(), 'the first wait does not let go');
});

test('a rejoin keeps the clock', async (t) => {
  tempDeck(t);
  const first = registerRun({ repo: REPO, pid: process.pid, session: 'key-one' });
  await delay(5);
  const again = registerRun({ repo: REPO, pid: process.pid, session: 'key-one' });
  assert.notEqual(again.lastSeenAt, first.lastSeenAt, 'the rejoin was seen');

  const { idle } = idleRecordOf(items, REPO, null);
  assert.equal(idle.letGoAt, new Date(Date.parse(first.startedAt) + HOUR).toISOString());
});

test('a repository with no run stays on its item clock', (t) => {
  tempDeck(t);
  registerRun({ repo: 'D:\\work\\other', pid: process.pid, session: 'key-two' });

  const { idle } = idleRecordOf(items, REPO, null);
  assert.equal(idle.since, '2026-12-02T03:00:00.000Z');
  assert.equal(idle.letGoAt, '2026-12-02T04:00:00.000Z');
});
