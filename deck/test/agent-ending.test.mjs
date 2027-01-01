/**
 * usage-limit-wait S1 (spec 3, 5, 7): what counts as the usage limit, and how long one refusal holds the deck's agents.
 * The endings under `fixtures/endings/` are what the real `claude -p --output-format json` 2.1.358 printed.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { dropOldEndings, endingOf, limitHold, limitWaiting, openEnding } from '../agent-ending.mjs';
import { closeStore } from '../store-rows.mjs';
import { tempDeck } from '../testUtils.mjs';

const MINUTE = 60_000;
const recorded = (name) => fs.readFileSync(new URL(`./fixtures/endings/${name}.json`, import.meta.url), 'utf8');
const fileOf = (dir, id) => path.join(dir, 'endings', `${id}.log`);

/** An ending holding `text`, last written `at` ms. */
function anEnding(dir, text, at = Date.now()) {
  const { id, fd } = openEnding();
  fs.writeSync(fd, text);
  fs.closeSync(fd);
  fs.utimesSync(fileOf(dir, id), new Date(at), new Date(at));
  return id;
}

test('only the usage limit is the limit', async (t) => {
  const dir = tempDeck(t);
  const refusal = recorded('five-hour');
  const talksOfLimits = JSON.stringify({ ...JSON.parse(recorded('success')), result: "You've hit your 5-hour limit, status 429, usage_limit_reached" });
  const cases = [
    ['the 5-hour limit', refusal, true],
    ['the weekly limit', recorded('weekly'), true],
    ['the limit after a warning on stderr, and one after it', `a warning\n${refusal}\nanother\n`, true],
    ['the limit after 100 KB of other output', `${'x'.repeat(100_000)}\n${refusal}`, true],
    ['another 429', recorded('plain-429'), false],
    ['a bad request', recorded('bad-request'), false],
    ['a success that talks of limits', talksOfLimits, false],
    ['a success after a refusal', `${refusal}\n${recorded('success')}`, false],
    ['an empty file', '', false],
    ['a file cut short', refusal.slice(0, -20), false],
    ['JSON that is no object', 'null\n[]\n7', false],
  ];
  for (const [what, text, limited] of cases) {
    await t.test(what, () => assert.equal(endingOf(anEnding(dir, text)).limited, limited));
  }
  for (const id of [undefined, null, '../../deck', '00000000-0000-4000-8000-000000000000']) {
    assert.deepEqual(endingOf(id), { limited: false, words: null, answer: '' }, `no file: ${id}`);
  }
});

test('the answer is whole, not the one short line the words are', (t) => {
  const long = `1 picture\n${'x'.repeat(2000)}`;
  assert.equal(endingOf(anEnding(tempDeck(t), JSON.stringify({ type: 'result', result: long }))).answer, long);
});

test('the wait is not stretched by reading the refusal again, or after a restart', (t) => {
  const dir = tempDeck(t);
  const now = Date.now();
  const at = now - 5 * MINUTE;
  const id = anEnding(dir, recorded('five-hour'), at);
  assert.equal(limitHold(now), null, 'nothing holds before it is read');

  endingOf(id);
  const hold = limitHold(now);
  assert.ok(Math.abs(hold.retryAt - (at + 15 * MINUTE)) < 1000, 'dated by the file');
  assert.equal(hold.words, "You've hit your 5-hour limit · resets 10pm (UTC)");

  endingOf(id);
  assert.deepEqual(limitHold(now), hold, 'the same after a second read');
  closeStore(dir);
  endingOf(id);
  assert.deepEqual(limitHold(now), hold, 'the same from a store opened again');

  endingOf(anEnding(dir, recorded('weekly'), at - MINUTE));
  assert.deepEqual(limitHold(now), hold, 'an older refusal read later does not shorten it');
  endingOf(anEnding(dir, recorded('weekly'), at + MINUTE));
  assert.ok(limitHold(now).retryAt > hold.retryAt, 'a newer refusal is a new wait');
});

test('a refusal hours old holds nothing', (t) => {
  const dir = tempDeck(t);
  assert.equal(endingOf(anEnding(dir, recorded('five-hour'), Date.now() - 3 * 60 * MINUTE)).limited, true);
  assert.equal(limitHold(), null);
  assert.equal(limitWaiting(), false);
});

test('a refusal dated ahead of the clock holds nothing and gives way to the next', (t) => {
  const dir = tempDeck(t);
  const now = Date.now();
  endingOf(anEnding(dir, recorded('five-hour'), now + 3 * 60 * MINUTE));
  assert.equal(limitHold(now), null);
  endingOf(anEnding(dir, recorded('weekly'), now));
  assert.ok(Math.abs(limitHold(now).retryAt - (now + 15 * MINUTE)) < 1000);
});

test('the deck is held up through the wait and two minutes past it', (t) => {
  const dir = tempDeck(t);
  const at = Date.now();
  assert.equal(limitWaiting(at), false, 'no refusal, no wait');
  endingOf(anEnding(dir, recorded('five-hour'), at));
  const seen = [1, 14, 16, 18].map((minutes) => [limitHold(at + minutes * MINUTE) !== null, limitWaiting(at + minutes * MINUTE)]);
  assert.deepEqual(seen, [[true, true], [true, true], [false, true], [false, false]]);
});

test('the last words are short, on one line, and withheld when they hold a credential', (t) => {
  const dir = tempDeck(t);
  const wordsOf = (text) => endingOf(anEnding(dir, text)).words;
  const saying = (result) => JSON.stringify({ ...JSON.parse(recorded('success')), result });
  assert.equal(wordsOf('Error: no such agent\n  at start\n'), 'Error: no such agent at start', 'an agent that never answered leaves what it printed');
  assert.equal(wordsOf(saying(`${'a'.repeat(500)}THE END`)).length, 300);
  assert.ok(wordsOf(saying(`${'a'.repeat(500)}THE END`)).endsWith('THE END'));
  assert.match(wordsOf(saying(`it said ghp_${'a1B2'.repeat(9)}`)), /withheld/);
  assert.match(wordsOf(saying(`it said\nghp_${'a1B2'.repeat(9)}`).slice(0, -20)), /withheld/, 'a line cut short, its escapes still in it');
  assert.equal(wordsOf(' \n'), null);
});

test('an ending goes 7 days after its last write', (t) => {
  const dir = tempDeck(t);
  dropOldEndings(Date.now()); // no folder yet: nothing to do, and no throw
  const day = 24 * 60 * MINUTE;
  const [old, young] = [8, 6].map((days) => anEnding(dir, 'x', Date.now() - days * day));
  dropOldEndings(Date.now());
  assert.deepEqual([old, young].map((id) => fs.existsSync(fileOf(dir, id))), [false, true]);
});
