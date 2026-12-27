/** `deck/png.mjs`: a PNG's size and drawn share, read from pictures a headless Chrome took (picture-first S2). */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { drawnShare, pngSize } from '../png.mjs';

const picture = (name) => fileURLToPath(new URL(`./fixtures/png/${name}.png`, import.meta.url));

/** The drawn picture with `edit` applied to its bytes, as a new file. */
function edited(edit) {
  const file = join(mkdtempSync(join(tmpdir(), 'png-')), 'x.png');
  writeFileSync(file, edit(Buffer.from(readFileSync(picture('drawn')))));
  return file;
}

test('an empty page has no drawn share, and a drawn one its share of cells', () => {
  assert.equal(drawnShare(picture('blank')), 0);
  // The page is a 64 by 48 box on a 160 by 160 white page: 4 by 3 of its 10 by 10 cells.
  assert.equal(drawnShare(picture('drawn')), 0.12);
  assert.deepEqual(pngSize(picture('drawn')), { width: 160, height: 160 });
});

test('a PNG shape that is not decoded gives null', () => {
  for (const [at, value] of [[24, 16], [25, 3], [28, 1]]) {
    assert.equal(drawnShare(edited((b) => { b[at] = value; return b; })), null);
  }
  // A header that claims a picture past the pixel bound is not inflated.
  assert.equal(drawnShare(edited((b) => { b.writeUInt32BE(2 ** 31, 16); return b; })), null);
});

test('a file that is not a PNG, or stops early, is refused by name', () => {
  assert.throws(() => pngSize(edited(() => Buffer.from('<html>'))), /x\.png: not a PNG/);
  assert.throws(() => drawnShare(edited((b) => b.subarray(0, 600))), /x\.png: a damaged PNG/);
});
