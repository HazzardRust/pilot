/**
 * Reads a PNG's size and how much of it is drawn (picture-first spec 2, A6), with node's own zlib.
 * Only the shape every capture here has is decoded: 8 bits a channel, not interlaced, no palette.
 */

import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Bytes a pixel per colour type, at 8 bits a channel: grey, RGB, grey with alpha, RGBA. */
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };
/** Past this many pixels a picture is not decoded: 8K is 33 million. */
const MAX_PIXELS = 40_000_000;
/** The side of the square cells the drawn share counts, in pixels. */
const CELL = 16;

/** The header of the PNG `data`, read from `file`; throws when it is not one. */
function header(data, file) {
  if (data.length < 33 || !data.subarray(0, 8).equals(SIGNATURE) || data.toString('latin1', 12, 16) !== 'IHDR') {
    throw new Error(`${file}: not a PNG`);
  }
  const [depth, colour, , , interlace] = data.subarray(24, 29);
  const [width, height] = [data.readUInt32BE(16), data.readUInt32BE(20)];
  if (!width || !height) throw new Error(`${file}: a PNG with no pixels`);
  return { width, height, depth, colour, interlace };
}

/** The PNG's width and height in pixels; throws when `file` is not a PNG. */
export function pngSize(file) {
  const { width, height } = header(readFileSync(file), file);
  return { width, height };
}

/** Every IDAT chunk's bytes, joined. */
function pixelData(data) {
  const parts = [];
  for (let at = 8; at + 12 <= data.length;) {
    const length = data.readUInt32BE(at);
    if (data.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(data.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  return Buffer.concat(parts);
}

/** The predictor of row filter 4: whichever of left, up and up-left is nearest `left + up - upLeft`. */
function paeth(left, up, upLeft) {
  const [a, b, c] = [Math.abs(up - upLeft), Math.abs(left - upLeft), Math.abs(left + up - 2 * upLeft)];
  if (a <= b && a <= c) return left;
  return b <= c ? up : upLeft;
}

/** Undoes each row's filter in place; a row is its filter byte, then `stride` bytes. */
function unfilter(rows, height, stride, bpp, file) {
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1);
    const filter = rows[start];
    if (filter > 4) throw new Error(`${file}: a damaged PNG, row filter ${filter}`);
    if (filter === 0) continue;
    for (let x = 0; x < stride; x += 1) {
      const at = start + 1 + x;
      const left = x >= bpp ? rows[at - bpp] : 0;
      const up = y ? rows[at - stride - 1] : 0;
      const upLeft = y && x >= bpp ? rows[at - stride - 1 - bpp] : 0;
      if (filter === 1) rows[at] += left;
      else if (filter === 2) rows[at] += up;
      else if (filter === 3) rows[at] += (left + up) >> 1;
      else rows[at] += paeth(left, up, upLeft);
    }
  }
}

/**
 * The share, 0 to 1, of the picture's 16 px cells that hold any pixel off its most common colour.
 * Null for a PNG shape this does not decode; throws on a file that is not a PNG or is damaged.
 */
export function drawnShare(file) {
  const data = readFileSync(file);
  const { width, height, depth, colour, interlace } = header(data, file);
  const bpp = CHANNELS[colour];
  if (depth !== 8 || !bpp || interlace !== 0 || width * height > MAX_PIXELS) return null;
  const stride = width * bpp;
  const size = (stride + 1) * height;
  let rows;
  try {
    rows = inflateSync(pixelData(data), { maxOutputLength: size });
  } catch (error) {
    throw new Error(`${file}: a damaged PNG, ${error.message}`);
  }
  if (rows.length !== size) throw new Error(`${file}: a damaged PNG, its pixels stop early`);
  unfilter(rows, height, stride, bpp, file);

  const pixel = (x, y) => rows.readUIntBE(y * (stride + 1) + 1 + x * bpp, bpp);
  const counts = new Map();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) counts.set(pixel(x, y), (counts.get(pixel(x, y)) ?? 0) + 1);
  }
  let [main, most] = [0, 0];
  for (const [value, count] of counts) if (count > most) [main, most] = [value, count];

  const drawn = new Set();
  const across = Math.ceil(width / CELL);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixel(x, y) !== main) drawn.add(Math.floor(y / CELL) * across + Math.floor(x / CELL));
    }
  }
  return drawn.size / (across * Math.ceil(height / CELL));
}
