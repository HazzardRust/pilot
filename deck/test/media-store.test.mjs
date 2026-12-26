/**
 * deck-media S1 (spec 1, 6; L2): a picture the user drops becomes a file under `<store>/media/<owner>/`, never bytes in
 * `deck.json`, and a reply carries only its small descriptor. Each test stands up a store of its own (`tempDeck`).
 *
 * The PNG is the Rune deck's own icon, a file a real encoder wrote, so the sniff is checked against a real producer.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';

import { descriptorsFor, ingest, mediaUrl, openMedia, parseMediaUrl } from '../media-store.mjs';
import { storeText } from '../store-text.mjs';
import { addReply, listItems, storeDir } from '../store.mjs';
import { postStored, tempDeck } from '../testUtils.mjs';

const PNG = fs.readFileSync(path.join(import.meta.dirname, '..', 'rune', 'assets', 'icon.png'));

/** The bytes as a request body arrives: chunks, then an end. */
const streamOf = (bytes, chunk = 512) => Readable.from(Array.from({ length: Math.ceil(bytes.length / chunk) }, (_, at) => bytes.subarray(at * chunk, (at + 1) * chunk)));

const aThread = () => postStored({ kind: 'question', title: 'Does the picture show?', body: 'Look at it.' });

test('a dropped PNG reaches the store as a file, and the reply carries a descriptor of under 300 bytes', async (t) => {
  const dir = tempDeck(t);
  const thread = aThread();

  const file = await ingest(thread.id, { bytes: streamOf(PNG), length: PNG.length, name: 'shot.png' }, 'user');

  assert.match(file.id, /^med_[0-9a-f]{12}$/);
  assert.deepEqual({ type: file.type, name: file.name, bytes: file.bytes }, { type: 'image/png', name: 'shot.png', bytes: PNG.length });
  assert.equal(file.url, `/media/${thread.id}/${file.id}.png`);
  const onDisk = path.join(dir, 'media', thread.id, `${file.id}.png`);
  assert.deepEqual(fs.readFileSync(onDisk), PNG, 'the bytes sit in the owner folder as they came');
  assert.deepEqual(openMedia(thread.id, `${file.id}.png`), { path: onDisk, type: 'image/png', size: PNG.length });

  // The same words on a twin thread with no file are the baseline, so what is measured is the attachment alone.
  const twin = aThread();
  const growth = (reply) => {
    const size = () => Buffer.byteLength(storeText(storeDir())); // not the files' own: a database grows by whole pages
    const before = size();
    reply();
    return size() - before;
  };
  const plain = growth(() => addReply(twin.id, 'here it is'));
  const grew = growth(() => addReply(thread.id, 'here it is', descriptorsFor(thread.id, [file.id]))) - plain;
  assert.ok(grew > 0 && grew <= 300, `the stored deck grew ${grew} bytes for one attachment`);
  assert.equal(storeText(storeDir()).includes(PNG.subarray(16, 40).toString('base64')), false, 'no bytes in deck.json');
  const said = listItems().find((item) => item.id === thread.id).replies.at(-1);
  assert.deepEqual(said.files, [file]);
});

test('a reply of files alone needs no words (E17)', async (t) => {
  tempDeck(t);
  const thread = aThread();
  const file = await ingest(thread.id, { bytes: streamOf(PNG), length: PNG.length, name: 'only.png' }, 'user');

  addReply(thread.id, '', descriptorsFor(thread.id, [file.id]));

  assert.deepEqual(listItems().find((item) => item.id === thread.id).replies.at(-1).files.map((said) => said.id), [file.id]);
  assert.throws(() => addReply(thread.id, ''), /non-empty/, 'no words and no files is still refused');
});

test('a fifth id is refused, and so is an id the owner does not hold (E3)', async (t) => {
  tempDeck(t);
  const thread = aThread();
  const other = aThread();
  const ids = [];
  for (let at = 0; at < 5; at += 1) ids.push((await ingest(thread.id, { bytes: streamOf(PNG), length: PNG.length, name: `p${at}.png` }, 'user')).id);

  assert.throws(() => descriptorsFor(thread.id, ids), (err) => err.said === 'A reply takes at most 4 files.' && err.status === 400);
  assert.equal(descriptorsFor(thread.id, ids.slice(0, 4)).length, 4);
  assert.throws(() => descriptorsFor(other.id, [ids[0]]), (err) => err.status === 400, 'another owner holds no such file');
  assert.throws(() => descriptorsFor(thread.id, ['../../deck']), (err) => err.status === 400);
});

test('a half upload never becomes a file, and leaves no .part (E7)', async (t) => {
  const dir = tempDeck(t);
  const thread = aThread();
  const half = PNG.subarray(0, Math.floor(PNG.length / 2));

  await assert.rejects(
    ingest(thread.id, { bytes: streamOf(half), length: PNG.length, name: 'cut.png' }, 'user'),
    (err) => err.status === 400 && err.said === 'Upload of cut.png stopped.',
  );
  const broken = new Readable({ read() {} });
  broken.push(PNG.subarray(0, 100));
  setImmediate(() => broken.destroy(new Error('aborted')));
  await assert.rejects(ingest(thread.id, { bytes: broken, length: PNG.length, name: 'gone.png' }, 'user'), (err) => err.said === 'Upload of gone.png stopped.');

  const folder = path.join(dir, 'media', thread.id);
  assert.deepEqual(fs.existsSync(folder) ? fs.readdirSync(folder) : [], []);
});

test('what is not a PNG or JPEG is refused at ingest and leaves nothing (E1, E10, spec 11)', async (t) => {
  const dir = tempDeck(t);
  const thread = aThread();
  const html = Buffer.from('<html><script>alert(1)</script></html>');

  await assert.rejects(
    ingest(thread.id, { bytes: streamOf(html), length: html.length, name: 'evil.png' }, 'user'),
    (err) => err.status === 415 && err.said === 'evil.png is not a PNG: its contents are not a kind the deck shows.',
  );
  const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x0a, 0, 0, 0, 0, 0]);
  await assert.rejects(
    ingest(thread.id, { bytes: streamOf(zip), length: zip.length, name: 'bundle.zip' }, 'user'),
    (err) => err.status === 415 && /^bundle\.zip can't be attached\. Allowed: PNG, JPEG, /.test(err.said),
  );
  await assert.rejects(ingest(thread.id, { bytes: streamOf(Buffer.alloc(0)), length: 0, name: 'none.png' }, 'user'), (err) => err.status === 400 && err.said === 'none.png is empty.');
  const folder = path.join(dir, 'media', thread.id);
  assert.deepEqual(fs.existsSync(folder) ? fs.readdirSync(folder) : [], []);
});

test('openMedia finds nothing from a name outside the layout', (t) => {
  tempDeck(t);
  for (const [owner, file] of [['itm_000000000000', '../deck.json'], ['..', 'med_000000000000.png'], ['itm_000000000000', 'med_000000000000.png'], ['itm_000000000000', 'med_000000000000.exe']]) {
    assert.equal(openMedia(owner, file), null, `${owner}/${file}`);
  }
});

test('the media layout has one owner: no other deck module holds a /media/ path pattern (F1)', () => {
  const deck = path.join(import.meta.dirname, '..');
  const modules = [...fs.readdirSync(deck),...fs.readdirSync(path.join(deck, 'ui')).map((name) => `ui/${name}`)];
  const holders = modules.filter((name) => name.endsWith('.mjs') && name !== 'media-store.mjs' && fs.readFileSync(path.join(deck, name), 'utf8').includes('\\/media\\/'));
  assert.deepEqual(holders, []);
  assert.deepEqual(parseMediaUrl(mediaUrl('itm_0123456789ab', 'med_0123456789ab.mp4')), { owner: 'itm_0123456789ab', id: 'med_0123456789ab', ext: 'mp4' });
  for (const url of ['/media/itm_0123456789ab/med_0123456789ab.exe', '/media/itm_0123456789ab/../deck.json', '/media/itm_0123456789ab/med_0123456789ab.png/x', 'x/media/itm_0123456789ab/med_0123456789ab.png', null]) {
    assert.equal(parseMediaUrl(url), null, String(url));
  }
});
