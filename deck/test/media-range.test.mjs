/**
 * deck-media S5 (spec 3, 6, 11; §2a E11): a player seeks by asking for a byte range, so `GET /media/...` answers `Range`
 * with 206 and the slice it named, and a range it cannot satisfy with 416. HEAD, which the web player's error path asks,
 * sits behind the same secret and the same URL-only lookup as GET. Through the deck's real HTTP server on a port.
 *
 * The bytes are the Rune deck's own icon, a file a real encoder wrote; a range does not care what kind it slices.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { deckOnAPort, postStored } from '../testUtils.mjs';

const PNG = fs.readFileSync(path.join(import.meta.dirname, '..', 'rune', 'assets', 'icon.png'));
const SECRET = 'media-range-test-secret';
const auth = { authorization: `Bearer ${SECRET}` };

/** A deck on a port holding one uploaded file; its base and the file's URL. */
async function aFile(t) {
  const base = await deckOnAPort(t, { secret: SECRET });
  const thread = postStored({ kind: 'question', title: 'Does it play?', body: 'Seek it.' });
  const answer = await fetch(`${base}/api/media?item=${thread.id}&name=shot.png`, { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream' }, body: PNG });
  assert.equal(answer.status, 201);
  return { base, url: `${base}${(await answer.json()).url}` };
}

const ranged = (url, range) => fetch(url, { headers: { ...auth, range } });

test('a range request gets 206 with the bytes it named, and one past the end gets 416', async (t) => {
  const { url } = await aFile(t);

  const middle = await ranged(url, 'bytes=100-199');
  assert.equal(middle.status, 206);
  assert.equal(middle.headers.get('content-range'), `bytes 100-199/${PNG.length}`);
  assert.equal(middle.headers.get('content-length'), '100');
  assert.deepEqual(Buffer.from(await middle.arrayBuffer()), PNG.subarray(100, 200));

  const beyond = await ranged(url, 'bytes=999999-');
  assert.equal(beyond.status, 416);
  assert.equal(beyond.headers.get('content-range'), `bytes */${PNG.length}`);
  await beyond.arrayBuffer();
});

test('an open range runs to the end, a suffix takes the last bytes, and an end past the file is cut to it', async (t) => {
  const { url } = await aFile(t);

  const open = await ranged(url, 'bytes=4700-');
  assert.equal(open.status, 206);
  assert.deepEqual(Buffer.from(await open.arrayBuffer()), PNG.subarray(4700));

  const suffix = await ranged(url, 'bytes=-48');
  assert.equal(suffix.status, 206);
  assert.equal(suffix.headers.get('content-range'), `bytes ${PNG.length - 48}-${PNG.length - 1}/${PNG.length}`);
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), PNG.subarray(PNG.length - 48));

  const long = await ranged(url, `bytes=0-${PNG.length + 500}`);
  assert.equal(long.status, 206);
  assert.equal(long.headers.get('content-range'), `bytes 0-${PNG.length - 1}/${PNG.length}`);
  assert.deepEqual(Buffer.from(await long.arrayBuffer()), PNG);
});

test('a range the deck does not serve is 416: backwards, empty suffix, several, another unit, not numbers', async (t) => {
  const { url } = await aFile(t);

  for (const range of ['bytes=200-100', 'bytes=-0', 'bytes=0-1,5-6', 'items=0-1', 'bytes=a-b', 'bytes=-', 'bytes= 1-2']) {
    const got = await ranged(url, range);
    assert.equal(got.status, 416, range);
    await got.arrayBuffer();
  }
});

test('a whole GET says it takes ranges, and HEAD is behind the secret and the URL-only lookup', async (t) => {
  const { base, url } = await aFile(t);

  const whole = await fetch(url, { headers: auth });
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  await whole.arrayBuffer();

  assert.equal((await fetch(url, { method: 'HEAD' })).status, 401);
  const head = await fetch(url, { method: 'HEAD', headers: auth });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(PNG.length));
  const gone = url.replace(/med_[0-9a-f]{12}/, 'med_000000000000');
  assert.equal((await fetch(gone, { method: 'HEAD', headers: auth })).status, 404);
  assert.equal((await fetch(`${base}/media/x/..%2Fdeck.json`, { method: 'HEAD', headers: auth })).status, 404);
});
