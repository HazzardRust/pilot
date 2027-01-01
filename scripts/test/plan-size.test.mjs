// build-in-layers S1 (spec 10; E1, E2, E5): the size line's grammar, and the words for a plan's parts.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { expectedSize, partsWords } from '../plan-size.mjs';

test('a size line is read wherever it stands in the text', () => {
  assert.deepEqual(
    expectedSize('The design.\r\nExpected size: 1,200 changed lines in 2 layers and 1 slice\r\nBase: pilot'),
    { lines: 1200, layers: 2, slices: 1 },
  );
  assert.deepEqual(expectedSize('Expected size: 640 changed lines in 1 layer'), { lines: 640, layers: 1, slices: 0 });
  assert.deepEqual(expectedSize('Expected size: 1 changed line in 1 layer and 2 slices'), { lines: 1, layers: 1, slices: 2 });
});

test('a size that is absent or unreadable is null, never a guess', () => {
  for (const text of [
    '',
    undefined,
    'The design.',
    'Expected size: 0 changed lines in 1 layer',
    'Expected size: about 300 changed lines in 1 layer',
    'Expected size: 12,00 changed lines in 1 layer',
    'Expected size: 300 changed lines in 0 layers',
    'Expected size: 300 changed lines in 3 slices',
    'Expected size: 300 changed lines',
    'Expected size: 300 changed lines in 1 layer or so',
    'The line reads Expected size: 300 changed lines in 1 layer',
  ]) assert.equal(expectedSize(text), null, String(text));
});

test('parts are named for what they are', () => {
  assert.equal(partsWords({ sliceCount: 1, layers: 1 }), '1 layer');
  assert.equal(partsWords({ sliceCount: 3, layers: 2 }), '2 layers, 1 slice');
  assert.equal(partsWords({ sliceCount: 3, layers: 1 }), '1 layer, 2 slices');
  assert.equal(partsWords({ sliceCount: 2, layers: 1 }), '1 layer, 1 slice', 'a layer cut in two');
  assert.equal(partsWords({ sliceCount: 1, layers: 2 }), '1 layer', 'two layers joined');
  assert.equal(partsWords({ sliceCount: 3 }), '3 slices', 'a plan signed before layers');
  assert.equal(partsWords({ sliceCount: 1 }), '1 slice');
});
