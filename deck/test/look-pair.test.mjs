/**
 * `pilot look pair` (picture-first S3). The browser is a recorder that keeps the page and the window it
 * was given, and leaves a drawn picture; no test starts a browser.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

import { pair } from '../look.mjs';

const DRAWN = fileURLToPath(new URL('./fixtures/png/drawn.png', import.meta.url));

/** A black grey-scale PNG of `width` by `height` at `file`; returns the path. */
function png(file, width, height) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    // The checksum is left at 0: nothing here reads it, and no browser opens the file.
    return Buffer.concat([length, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  const rows = deflateSync(Buffer.alloc((width + 1) * height));
  writeFileSync(file, Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header), chunk('IDAT', rows), chunk('IEND', Buffer.alloc(0))]));
  return file;
}

/** Runs `pair` on `images`, start n leaving the nth of `shots` (the last one from then on, null for no picture); returns its result, what it wrote on stderr, and each start's window and page. */
async function run(images, out, shots = [DRAWN]) {
  const starts = [];
  const spawn = (command, args) => {
    const value = (flag) => args.find((arg) => arg.startsWith(`--${flag}=`)).slice(flag.length + 3);
    starts.push({ window: value('window-size').split(',').map(Number), page: readFileSync(fileURLToPath(args.at(-1)), 'utf8') });
    if (starts.length > 4) throw new Error('pair keeps starting browsers');
    const shot = shots[Math.min(starts.length, shots.length) - 1];
    if (shot) copyFileSync(shot, value('screenshot'));
    return { status: 0 };
  };
  const before = process.env.PILOT_LOOK_BROWSER;
  process.env.PILOT_LOOK_BROWSER = DRAWN;
  let err = '';
  try {
    const result = await pair(images, out, { spawn, err: { write: (text) => { err += text; } } });
    return { ...result, err, starts };
  } finally {
    if (before === undefined) delete process.env.PILOT_LOOK_BROWSER;
    else process.env.PILOT_LOOK_BROWSER = before;
  }
}

const folder = () => mkdtempSync(join(tmpdir(), 'pair-'));
/** The width and height each picture is drawn at. */
const drawnAt = (page) => [...page.matchAll(/<img [^>]*width="(\d+)" height="(\d+)"/g)].map(([, width, height]) => [Number(width), Number(height)]);

test('images of different sizes are drawn at one height', async () => {
  const dir = folder();
  const { status, starts: [{ window, page }] } = await run([png(join(dir, 'a.png'), 2560, 1600), png(join(dir, 'b.png'), 1280, 800)], join(dir, 'out.png'));
  assert.equal(status, 0);
  assert.deepEqual(drawnAt(page), [[1280, 800], [1280, 800]]);
  assert.ok(window[0] >= 2560 && window[1] >= 800, `the window ${window} holds both`);
});

test('a small picture does not shrink the others past reading', async () => {
  const dir = folder();
  const { starts: [{ page }] } = await run([png(join(dir, 'a.png'), 1280, 800), png(join(dir, 'b.png'), 320, 200)], join(dir, 'out.png'));
  assert.deepEqual(drawnAt(page), [[1280, 800], [1280, 800]]);
});

test('each image is labelled with its file name', async () => {
  const dir = folder();
  const { starts: [{ page }] } = await run([png(join(dir, 'z&amp;.png'), 40, 40), png(join(dir, 'a.png'), 40, 40)], join(dir, 'out.png'));
  assert.deepEqual([...page.matchAll(/<b>(.*?)<\/b>/g)].map(([, name]) => name), ['z&amp;amp;.png', 'a.png']);
});

test('two pictures of one name are told apart by their folders', async () => {
  const dir = folder();
  for (const name of ['reference', 'build']) mkdirSync(join(dir, name));
  const { starts: [{ page }] } = await run(['reference', 'build'].map((name) => png(join(dir, name, 'home.png'), 40, 40)), join(dir, 'out.png'));
  assert.deepEqual([...page.matchAll(/<b>(.*?)<\/b>/g)].map(([, name]) => name), ['reference/home.png', 'build/home.png']);
});

test('fewer than 2, more than 4, or a file that is not a PNG is refused', async () => {
  const dir = folder();
  const good = png(join(dir, 'good.png'), 40, 40);
  const text = join(dir, 'text.png');
  writeFileSync(text, 'not a picture');
  const cut = join(dir, 'cut.png');
  writeFileSync(cut, readFileSync(good).subarray(0, 45));
  const out = join(dir, 'out.png');
  for (const [images, named] of [[[good], good], [Array(5).fill(good), good], [[good, text], text], [[good, cut], cut], [[good, join(dir, 'gone.png')], 'gone.png']]) {
    const { status, err, starts } = await run(images, out);
    assert.equal(status, 1);
    assert.ok(err.includes(named) && err.includes('2 to 4 PNGs'), err);
    assert.equal(starts.length, 0);
    assert.equal(existsSync(out), false);
  }
});

test('a picture handed in is never overwritten by the pair', async () => {
  const dir = folder();
  const [a, b] = [png(join(dir, 'a.png'), 40, 40), png(join(dir, 'b.png'), 40, 40)];
  const before = readFileSync(b);
  const { status, err, starts } = await run([a, b], b);
  assert.equal(status, 1);
  assert.match(err, /--out/);
  assert.equal(starts.length, 0);
  assert.deepEqual(readFileSync(b), before);
});

/** A drawn picture over 5 MB in `dir`; returns its path. */
function largePicture(dir) {
  const large = join(dir, 'large.png');
  writeFileSync(large, Buffer.concat([readFileSync(DRAWN), Buffer.alloc(6_000_000)]));
  return large;
}

test('a pair over 5 MB is drawn again smaller', async () => {
  const dir = folder();
  const images = [png(join(dir, 'a.png'), 1280, 800), png(join(dir, 'b.png'), 1280, 800)];
  const { status, starts } = await run(images, join(dir, 'out.png'), [largePicture(dir), DRAWN]);
  assert.equal(status, 0);
  assert.equal(starts.length, 2);
  assert.ok(drawnAt(starts[1].page)[0][1] < 800);
});

test('a second draw that writes nothing fails, and leaves no picture', async () => {
  const dir = folder();
  const out = join(dir, 'out.png');
  const images = [png(join(dir, 'a.png'), 1280, 800), png(join(dir, 'b.png'), 1280, 800)];
  const { status, starts } = await run(images, out, [largePicture(dir), null]);
  assert.equal(status, 1);
  assert.equal(starts.length, 2);
  assert.equal(existsSync(out), false);
});
