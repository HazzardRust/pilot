/**
 * The usage line's words and figures, asked of the one builder every client draws from.
 *
 * Run with: node --test hooks/test/usage-line.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { usageLine, lineText } = require('../lib/usage-line.js');
const { marksFor } = require('../context-size-guard.js');

const NOW = 1_800_000_000_000;
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A plan limit whose window ends `seconds` after NOW. */
const limit = (pct, seconds) => ({ pct, resetsAt: NOW / 1000 + seconds });
const segment = (reading, key) => usageLine(reading, NOW).find((s) => s.key === key);
const ctxOf = (tokens, window = 1_000_000) =>
  segment({ ctx: { tokens, window }, session: null, weekly: null }, 'ctx');
const sesOf = (session) => segment({ session, weekly: null }, 'ses');

test("the ticket's line", () => {
  const line = usageLine({
    ctx: { tokens: 245_000, window: 1_000_000 },
    session: limit(5, 4 * HOUR + 13 * MINUTE),
    weekly: limit(13, 2 * DAY + 19 * HOUR),
  }, NOW);
  assert.strictEqual(lineText(line), 'ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h');
});

test('the percentage is of the mark', () => {
  assert.strictEqual(ctxOf(245_000).pct, '94%');
  assert.strictEqual(ctxOf(259_999).pct, '99%', 'rounded down, so 100% never shows before the mark');
  assert.strictEqual(ctxOf(260_000).pct, '100%');
  assert.strictEqual(ctxOf(300_000).pct, '115%');
  for (const window of [null, 200_000]) {
    const { hard } = marksFor(window);
    assert.strictEqual(ctxOf(hard, window).pct, '100%', `at the mark of a ${window} window`);
    assert.strictEqual(ctxOf(hard - 1, window).pct, '99%', `just under the mark of a ${window} window`);
  }
});

test("ctx is banded on the guard's marks, red from the hand-off mark", () => {
  const bands = [224_999, 225_000, 259_999, 260_000, 300_000].map((tokens) => ctxOf(tokens).band);
  assert.deepStrictEqual(bands, ['fine', 'warm', 'warm', 'high', 'high']);
  assert.deepStrictEqual([143_999, 144_000, 166_400].map((tokens) => ctxOf(tokens, 200_000).band), ['fine', 'warm', 'high']);
});

test('ses and wk are banded at 80, 90 and 95', () => {
  const pcts = [0, 79, 80, 89, 90, 94, 95, 100];
  const wanted = ['fine', 'fine', 'warm', 'warm', 'high', 'high', 'critical', 'critical'];
  assert.deepStrictEqual(pcts.map((pct) => sesOf(limit(pct, HOUR)).band), wanted);
  assert.deepStrictEqual(
    pcts.map((pct) => segment({ session: null, weekly: limit(pct, HOUR) }, 'wk').band), wanted,
  );
});

test('time left', () => {
  const left = (seconds) => sesOf(limit(5, seconds)).detail;
  assert.strictEqual(left(2 * DAY + 19 * HOUR + 59 * MINUTE), '2d 19h', 'cut down, not rounded');
  assert.strictEqual(left(DAY), '1d 0h');
  assert.strictEqual(left(4 * HOUR + 13 * MINUTE + 59), '4h 13m');
  assert.strictEqual(left(HOUR), '1h 0m');
  assert.strictEqual(left(13 * MINUTE), '13m');
  assert.strictEqual(left(59), '<1m');
});

test('a segment says when it stops being true', () => {
  assert.strictEqual(sesOf(limit(5, HOUR)).until, NOW + HOUR * 1000);
  const at = NOW - HOUR * 1000;
  const ctx = segment({ ctx: { tokens: 1000, window: null, at }, session: null, weekly: null }, 'ctx');
  assert.strictEqual(ctx.until, at + 12 * HOUR * 1000);
  assert.strictEqual(ctxOf(1000).until, null, 'a reading taken now carries no end');
});

test('unknown, never 0%', () => {
  const unknown = (key) => ({ key, pct: null, band: null, detail: null, until: null });
  const none = usageLine({ ctx: null, session: null, weekly: null }, NOW);
  assert.deepStrictEqual(none, [unknown('ctx'), unknown('ses'), unknown('wk')]);
  assert.strictEqual(lineText(none), 'ctx unknown - ses unknown - wk unknown');

  assert.deepStrictEqual(sesOf(limit(5, 0)), unknown('ses'), 'a limit at its reset');
  assert.deepStrictEqual(sesOf(limit(5, -1)), unknown('ses'), 'a limit past its reset');
  for (const broken of [{}, { pct: '5' }, { pct: Infinity }, 'nonsense', 7]) {
    assert.deepStrictEqual(sesOf(broken), unknown('ses'), JSON.stringify(broken));
  }
  for (const tokens of [undefined, '245000', NaN, Infinity, -1, 0]) {
    assert.deepStrictEqual(ctxOf(tokens), unknown('ctx'), `a count of ${tokens}`);
  }

  const old = { tokens: 1000, window: null, at: NOW - 12 * HOUR * 1000 - 1 };
  assert.deepStrictEqual(segment({ ctx: old, session: null, weekly: null }, 'ctx'), unknown('ctx'), 'over 12 hours old');
});

test('a limit with no reset time shows its percentage alone', () => {
  const session = { pct: 5, resetsAt: null };
  assert.strictEqual(lineText([sesOf(session)]), 'ses 5%');
  assert.strictEqual(sesOf(session).until, null);
});

test('a reading of no session has no ctx segment', () => {
  const line = usageLine({ session: limit(5, 13 * MINUTE), weekly: null }, NOW);
  assert.strictEqual(lineText(line), 'ses 5% 13m - wk unknown');
});
