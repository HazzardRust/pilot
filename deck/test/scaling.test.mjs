/**
 * pins-remeasured S3, spec 4 (L5): `growthRatio` tells a scan whose time grows with the square of
 * its input from one that grows in step with it, whatever the machine's speed or load.
 */

import { test } from 'node:test';
import assert from 'node:assert';

import { growthRatio, scalesBadly } from './scaling.mjs';

const letters = (bytes) => 'ab'.repeat(bytes / 2);

// Compares every character with every eighth later one: four times the input, sixteen times the work.
function quadratic(s) {
  let pairs = 0;
  for (let i = 0; i < s.length; i++) {
    for (let j = i; j < s.length; j += 8) if (s.charCodeAt(i) === s.charCodeAt(j)) pairs++;
  }
  return pairs;
}

test('a quadratic scan reads its growth', () => {
  // Fastest of the default five per size (L5): with two, one interrupted 8 KiB run read the ratio under 12 in 1 of
  // 50 loaded runs (pins-remeasured QA); under one busy loop per core five read 15.7 at the lowest of 60.
  const { ratio, ms } = growthRatio(quadratic, letters, { sizes: [8192, 32768] });
  assert.ok(ratio >= 12, `a quadratic scan grows about 16x, read ${ratio.toFixed(1)} (${ms} ms)`);
});

// Readings measured on this repository's machine (pins-remeasured S3), not derived from the limits.
test('the pre-S13 quadratic scanner is flagged on its measured readings', () => {
  assert.ok(scalesBadly({ ratio: 16.1, ms: [266, 4282] }));
  assert.ok(scalesBadly({ ratio: 16.06, ms: [339, 5443] }));
});

test('a large ratio on a scan that stays fast is load noise, not a failure', () => {
  // A bursty-load reading of a linear shape: 34.4x, but 9.8 ms at 128 KiB.
  assert.ok(!scalesBadly({ ratio: 34.4, ms: [0.28555, 9.8134] }));
});

test('a slow scan that grows linearly is not flagged by the growth check', () => {
  assert.ok(!scalesBadly({ ratio: 4.2, ms: [1500, 6300] }));
});

test('a scan fails at 8x and 500 ms, each bound inclusive', () => {
  assert.ok(scalesBadly({ ratio: 8, ms: [62.5, 500] }));
  assert.ok(!scalesBadly({ ratio: 7.99, ms: [62.5, 500] }));
  assert.ok(!scalesBadly({ ratio: 8, ms: [62.5, 499.99] }));
});

test('each timing is the fastest of its runs, one input built per size', () => {
  const built = [];
  let calls = 0;
  const { ms } = growthRatio(
    () => calls++,
    (bytes) => {
      built.push(bytes);
      return '';
    },
    { sizes: [10, 40], runs: 3 },
  );
  assert.deepStrictEqual(built, [10, 40]);
  assert.strictEqual(calls, 6);
  assert.strictEqual(ms.length, 2);
});
