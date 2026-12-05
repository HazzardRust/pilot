#!/usr/bin/env node
/**
 * session-start-deck-wait S1: the start wait, `hooks/lib/deck-wait.js`.
 *
 * A session's start-up call can reach the deck's port before the deck is listening. A refused connection
 * sent nothing, so it is retried every `START_POLL_MS` until `START_WAIT_MS` from the first attempt; anything
 * else (a timeout, an HTTP status) is a deck that is there, and fails at once (L2). The clock and the sleep are
 * injected, so no test here waits.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { START_WAIT_MS, START_POLL_MS, refused, whileRefused } = require('../lib/deck-wait.js');

/** The two shapes a refusal arrives in: Node's `http` sets `code`, `fetch` wraps it as `cause`. */
function httpRefusal() {
  const err = new Error('connect ECONNREFUSED 127.0.0.1:4999');
  err.code = 'ECONNREFUSED';
  return err;
}
function fetchRefusal() {
  const cause = new Error('connect ECONNREFUSED 127.0.0.1:4999');
  cause.code = 'ECONNREFUSED';
  return new TypeError('fetch failed', { cause: cause });
}

/** A clock that moves only when the injected sleep is called. */
function fakeTime() {
  let now = 1000;
  const slept = [];
  return {
    clock: function () { return now; },
    sleep: async function (ms) { slept.push(ms); now += ms; },
    advance: function (ms) { now += ms; },
    slept: slept,
    at: function () { return now; },
  };
}

test('the bound is 3 s and the poll 250 ms', function () {
  assert.strictEqual(START_WAIT_MS, 3000);
  assert.strictEqual(START_POLL_MS, 250);
});

test('a refusal is either shape; anything else is not', function () {
  assert.strictEqual(refused(httpRefusal()), true);
  assert.strictEqual(refused(fetchRefusal()), true);
  const late = new Error('the deck did not answer within 1500ms');
  late.code = 'ETIMEDOUT';
  assert.strictEqual(refused(late), false);
  assert.strictEqual(refused(new Error('the deck answered 401')), false);
  assert.strictEqual(refused(undefined), false);
  assert.strictEqual(refused(null), false);
  assert.strictEqual(refused('ECONNREFUSED'), false);
});

test('a refusal is retried until the deck answers', async function () {
  const time = fakeTime();
  const errors = [httpRefusal(), fetchRefusal()];
  let attempts = 0;
  const answer = await whileRefused(async function () {
    attempts += 1;
    if (errors.length) throw errors.shift();
    return 'items';
  }, { clock: time.clock, sleep: time.sleep });

  assert.strictEqual(attempts, 3);
  assert.deepStrictEqual(answer, { value: 'items', waitedMs: 500 });
  assert.deepStrictEqual(time.slept, [250, 250]);
});

test('an answer at the first attempt waited nothing', async function () {
  const time = fakeTime();
  const answer = await whileRefused(async function () {
    time.advance(40); // a slow first answer is not a wait
    return 1;
  }, { clock: time.clock, sleep: time.sleep });
  assert.deepStrictEqual(answer, { value: 1, waitedMs: 0 });
  assert.deepStrictEqual(time.slept, []);
});

test('a non-refusal fails at once', async function () {
  const late = new Error('the deck did not answer within 1500ms');
  late.code = 'ETIMEDOUT';
  const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  for (const failure of [late, timeout, new Error('the deck answered /api/started with 401')]) {
    const time = fakeTime();
    let attempts = 0;
    await assert.rejects(
      whileRefused(async function () { attempts += 1; throw failure; }, { clock: time.clock, sleep: time.sleep }),
      function (err) { return err === failure; }
    );
    assert.strictEqual(attempts, 1, failure.message);
    assert.deepStrictEqual(time.slept, [], failure.message);
  }
});

test('the bound ends the wait with the last refusal', async function () {
  const time = fakeTime();
  const first = time.at();
  const startedAt = [];
  let last;
  await assert.rejects(
    whileRefused(async function () {
      startedAt.push(time.at() - first);
      time.advance(3); // a refused connect costs a few milliseconds
      last = httpRefusal();
      throw last;
    }, { clock: time.clock, sleep: time.sleep }),
    function (err) { return err === last; }
  );
  assert.ok(startedAt.length > 1, 'it retried');
  assert.ok(startedAt.every(function (ms) { return ms <= 3000; }), 'no attempt started past the bound: ' + startedAt.join(', '));
  const gaveUp = time.at() - first;
  assert.ok(gaveUp >= 3000 && gaveUp < 3000 + 10, 'it gave up at the bound, neither a poll early nor a poll late: ' + gaveUp);
});

test('a refusal then a non-refusal fails at once with the non-refusal', async function () {
  const time = fakeTime();
  const status = new Error('the deck answered 500');
  const errors = [httpRefusal(), status];
  await assert.rejects(
    whileRefused(async function () { throw errors.shift(); }, { clock: time.clock, sleep: time.sleep }),
    function (err) { return err === status; }
  );
  assert.deepStrictEqual(time.slept, [250]);
});
