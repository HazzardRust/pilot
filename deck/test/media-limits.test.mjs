/**
 * deck-media S2 (spec 2, 5, 11, 15; A2, A9, A13, A14): every kind the deck takes is known by its bytes, and every limit
 * is refused through `ingest` with its number in the plain sentence §2a gives it. Each test stands up its own store.
 *
 * The PNG is the Rune deck's own icon, a real encoder's file. No encoder for the other kinds is on this machine (no
 * ffmpeg; A7 has the user install it), so their fixtures are built here from each format's published header layout:
 * the sniff and `mp4Ms` are checked against the format, and QA plays a real recording in both clients (the slice's Misses).
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';

import { LIMITS, mp4Ms, sniff } from '../media-limits.mjs';
import { descriptorsFor, ingest } from '../media-store.mjs';
import { postStored, tempDeck } from '../testUtils.mjs';

const MB = 1024 * 1024;
const PNG = fs.readFileSync(path.join(import.meta.dirname, '..', 'rune', 'assets', 'icon.png'));

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const le32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const box = (type, ...body) => { const inner = Buffer.concat(body); return Buffer.concat([u32(inner.length + 8), Buffer.from(type, 'latin1'), inner]); };

/** An ISO base media file (ISO/IEC 14496-12): `ftyp`, then `moov` holding a version-0 `mvhd` of `ms` at 1000 ticks a second, `mdat`, and padding to `size`. */
function mp4({ ms = 5000, brand = 'isom', size = 0, version = 0 } = {}) {
  const mvhd = version === 1
    ? box('mvhd', Buffer.from([1, 0, 0, 0]), Buffer.alloc(16), u32(600), Buffer.concat([u32(0), u32(Math.round((ms * 600) / 1000))]), Buffer.alloc(80))
    : box('mvhd', Buffer.alloc(4), Buffer.alloc(8), u32(1000), u32(ms), Buffer.alloc(80));
  const head = Buffer.concat([box('ftyp', Buffer.from(`${brand}\0\0\0\0isommp41`, 'latin1')), box('moov', mvhd, box('trak', Buffer.alloc(16))), box('mdat', Buffer.alloc(64, 7))]);
  return size > head.length + 8 ? Buffer.concat([head, box('free', Buffer.alloc(size - head.length - 8))]) : head;
}

/** A canonical PCM WAV (RIFF/WAVE, `fmt `, `data`) of `bytes` in all. */
const wav = (bytes = 4096) => {
  const data = bytes - 44;
  return Buffer.concat([Buffer.from('RIFF'), le32(bytes - 8), Buffer.from('WAVEfmt '), le32(16), Buffer.from([1, 0, 1, 0]), le32(8000), le32(16000), Buffer.from([2, 0, 16, 0]), Buffer.from('data'), le32(data), Buffer.alloc(data)]);
};

/** A ZIP's local file header ("PK\x03\x04") and a stored entry: what a renamed archive opens with. */
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x0a, 0, 0, 0, 0, 0]), Buffer.alloc(16), Buffer.from([5, 0, 0, 0]), Buffer.from('a.txthello')]);

const FIXTURES = {
  png: PNG,
  jpg: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]), Buffer.from('JFIF\0'), Buffer.alloc(32)]),
  gif: Buffer.from('474946383961010001008000000000ffffff21f90401000000002c00000000010001000002024401003b', 'hex'),
  webp: Buffer.concat([Buffer.from('RIFF'), le32(26), Buffer.from('WEBPVP8L'), le32(10), Buffer.alloc(10)]),
  mp3: Buffer.concat([Buffer.from('ID3'), Buffer.from([4, 0, 0, 0, 0, 0, 0]), Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(413)]),
  wav: wav(),
  m4a: mp4({ brand: 'M4A ' }),
  ogg: Buffer.concat([Buffer.from('OggS'), Buffer.from([0, 2]), Buffer.alloc(22), Buffer.from('\x01vorbis')]),
  mp4: mp4(),
  txt: Buffer.from('build 42 passed\nnaïve café ✓\n'),
};

/** The bytes as a request body arrives: chunks of 64 KB, made as they are read so a 51 MB body is never held. */
const streamOf = (bytes, { pause = false } = {}) => Readable.from((async function* chunks() {
  for (let at = 0; at < bytes.length; at += 64 * 1024) {
    if (pause) await new Promise((resolve) => setImmediate(resolve));
    yield bytes.subarray(at, at + 64 * 1024);
  }
})());
const upload = (owner, bytes, name, by = 'user', pause = false) => ingest(owner, { bytes: streamOf(bytes, { pause }), length: bytes.length, name }, by);
const padded = (head, bytes) => Buffer.concat([head, Buffer.alloc(bytes - head.length)]);
const aThread = () => postStored({ kind: 'question', title: 'Does the file show?', body: 'Look at it.' }).id;
const held = (dir, owner) => { const folder = path.join(dir, 'media', owner); return fs.existsSync(folder) ? fs.readdirSync(folder) : []; };

/** A committed file of `bytes` in `owner`'s folder, made sparse by truncation so no test writes 2 GB. */
function prefill(dir, owner, bytes) {
  const folder = path.join(dir, 'media', owner);
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'med_00000000000f.mp4');
  fs.writeFileSync(file, '');
  fs.truncateSync(file, bytes);
}

test('a ZIP named .png is refused by contents (E10, spec 11)', async (t) => {
  const dir = tempDeck(t);
  const owner = aThread();

  await assert.rejects(upload(owner, ZIP, 'shot.png'), (err) => err.status === 415 && err.said === 'shot.png is not a PNG: its contents are not a kind the deck shows.');
  await assert.rejects(upload(owner, ZIP, 'clip.mp4'), (err) => err.status === 415 && err.said === 'clip.mp4 is not an MP4: its contents are not a kind the deck shows.');
  await assert.rejects(upload(owner, Buffer.from('<html><script>alert(1)</script></html>'), 'page.gif'), (err) => err.status === 415 && err.said === 'page.gif is not a GIF: its contents are not a kind the deck shows.');
  await assert.rejects(upload(owner, ZIP, 'bundle.zip'), (err) => err.status === 415 && err.said === "bundle.zip can't be attached. Allowed: PNG, JPEG, GIF, WebP, MP3, WAV, M4A, OGG, MP4, text.");
  assert.deepEqual(held(dir, owner), []);
});

test('each kind is known by its bytes, whatever its name says', async (t) => {
  tempDeck(t);
  const owner = aThread();
  const expected = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', mp4: 'video/mp4', txt: 'text/plain; charset=utf-8' };
  for (const [ext, bytes] of Object.entries(FIXTURES)) {
    assert.equal(sniff(bytes)?.type, expected[ext], ext);
    const file = await upload(owner, bytes, `named-${ext}.bin`);
    assert.equal(file.type, expected[ext], `${ext} uploaded`);
    assert.ok(file.url.endsWith(`.${ext}`), file.url);
  }
  assert.equal(sniff(Buffer.from('ID3 notes from the call\n'))?.kind, 'text', 'a text file opening "ID3" stays text');
  assert.equal(sniff(Buffer.from([0x68, 0x69, 0x00, 0x21])), null, 'a NUL is not text');
  assert.equal(sniff(Buffer.from([0xc3, 0x28])), null, 'malformed UTF-8 is not text');
  assert.equal(sniff(Buffer.concat([Buffer.from('a'.repeat(10)), Buffer.from([0xe2, 0x9c])]))?.kind, 'text', 'a character cut at the head end is still text');
  assert.equal(sniff(mp4({ brand: 'heic' })), null, 'an ftyp of another brand is no kind the deck shows');
});

test('each limit is refused with its number (E2, E4, E8)', async (t) => {
  const dir = tempDeck(t);
  const owner = aThread();

  await assert.rejects(upload(owner, padded(PNG, 6 * MB), 'big.png'), (err) => err.status === 413 && err.said === 'big.png is 6 MB. Images can be at most 5 MB.');
  await assert.rejects(upload(owner, wav(51 * MB), 'talk.wav'), (err) => err.status === 413 && err.said === 'talk.wav is 51 MB. Audio can be at most 50 MB.');
  await assert.rejects(upload(owner, Buffer.alloc(6 * MB, 'a'), 'run.log'), (err) => err.status === 413 && err.said === 'run.log is 6 MB. Text files can be at most 5 MB.');
  await assert.rejects(upload(owner, padded(mp4(), 51 * MB), 'demo.mp4'), (err) => err.status === 413 && err.said === 'demo.mp4 is 51 MB. Videos can be at most 50 MB.');
  await assert.rejects(upload(owner, Buffer.alloc(0), 'none.wav'), (err) => err.status === 400 && err.said === 'none.wav is empty.');
  assert.ok((await upload(owner, padded(PNG, LIMITS.image), 'edge.png')).id, 'exactly 5 MB is taken');

  const full = aThread();
  prefill(dir, full, LIMITS.perOwner - MB);
  await assert.rejects(upload(full, wav(2 * MB), 'more.wav'), (err) => err.status === 409 && err.said === 'This ticket already holds 200 MB of media; it frees when the ticket closes.');

  prefill(dir, aThread(), LIMITS.folder - MB);
  await assert.rejects(upload(aThread(), wav(2 * MB), 'last.wav'), (err) => err.status === 409 && err.said === "The deck's media folder is full (2 GB); kept media frees 90 days after its ticket closes.");
  assert.deepEqual(held(dir, full), ['med_00000000000f.mp4'], 'a refusal leaves no file');
});

test('an agent recording past a limit is refused (E16, A14)', async (t) => {
  const dir = tempDeck(t);
  const owner = aThread();
  const agent = 'pilot-qa';

  await assert.rejects(upload(owner, mp4({ ms: 42_000 }), 'long.mp4', agent), (err) => err.status === 409 && err.said === 'recording is 42 s; at most 30 s.');
  await assert.rejects(upload(owner, padded(mp4({ ms: 20_000 }), 11 * MB), 'heavy.mp4', agent), (err) => err.status === 413 && err.said === 'heavy.mp4 is 11 MB. Recordings can be at most 10 MB.');
  await assert.rejects(upload(owner, wav(), 'voice.wav', agent), (err) => err.status === 415 && /Recordings are MP4 only\.$/.test(err.said));
  for (let at = 0; at < 3; at += 1) {
    const file = await upload(owner, mp4({ ms: 20_000, size: 3 * MB }), `take${at}.mp4`, agent);
    assert.equal(file.type, 'video/mp4');
  }
  await assert.rejects(upload(owner, mp4({ ms: 20_000 }), 'take3.mp4', agent), (err) => err.status === 409 && err.said === 'this ticket already has 3 recordings.');
  assert.ok((await upload(owner, mp4({ ms: 42_000 }), 'mine.mp4', 'user')).id, "a user's video is held to size only");
  assert.ok((await upload(owner, FIXTURES.png, 'shot.png', agent)).id, 'a screenshot is not a recording');
  assert.equal(held(dir, owner).filter((file) => file.endsWith('.mp4')).length, 4);
});

test("a video's descriptor carries its length, a picture's none (F7)", async (t) => {
  tempDeck(t);
  const owner = aThread();

  const clip = await upload(owner, mp4(), 'clip.mp4');
  assert.equal(clip.ms, 5000);
  assert.deepEqual(descriptorsFor(owner, [clip.id])[0], clip, 'a reply carries the same length');
  assert.equal('ms' in (await upload(owner, PNG, 'shot.png')), false);
});

test('two commits racing the quota give one refusal (E12)', async (t) => {
  const dir = tempDeck(t);
  const owner = aThread();
  prefill(dir, owner, LIMITS.perOwner - 10 * MB);

  const results = await Promise.allSettled([upload(owner, wav(6 * MB), 'a.wav', 'user', true), upload(owner, wav(6 * MB), 'b.wav', 'user', true)]);

  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  const refused = results.find((r) => r.status === 'rejected').reason;
  assert.equal(refused.said, 'This ticket already holds 200 MB of media; it frees when the ticket closes.');
  assert.equal(held(dir, owner).filter((file) => file.endsWith('.wav') || file.endsWith('.part')).length, 1);
});

test('a credential in a text file is refused, and no file is left (E14, A9)', async (t) => {
  const dir = tempDeck(t);
  const owner = aThread();
  const log = Buffer.from(`${'step ok\n'.repeat(20_000)}curl -H "Authorization: Bearer ${'ghp_'}${'a1B2'.repeat(9)}" https://api.github.com\nstep ok\n`);

  await assert.rejects(upload(owner, log, 'ci.log'), (err) => err.status === 422 && err.said === 'ci.log looks like it holds a credential, so it was not attached.');
  assert.deepEqual(held(dir, owner), []);
  assert.ok((await upload(owner, Buffer.from('the token field is nullable\n'), 'notes.txt')).id, 'talk about tokens is taken');
});

test('MP4 length reads without ffmpeg', (t) => {
  const dir = tempDeck(t);
  const at = (name, bytes) => { const file = path.join(dir, name); fs.writeFileSync(file, bytes); return file; };

  const five = mp4Ms(at('five.mp4', mp4({ ms: 5000 })));
  assert.ok(Math.abs(five - 5000) <= 50, `${five} ms`);
  assert.equal(mp4Ms(at('v1.mp4', mp4({ ms: 5000, version: 1 }))), 5000, 'a version-1 mvhd');
  assert.equal(mp4Ms(at('none.mp4', box('ftyp', Buffer.from('isom\0\0\0\0'), Buffer.alloc(4)))), null, 'no moov');
  assert.equal(mp4Ms(at('cut.mp4', mp4().subarray(0, 40))), null, 'a moov cut short');
  assert.equal(mp4Ms(path.join(dir, 'missing.mp4')), null);

  // A fragmented file: mvhd says 0, `moov/mvex/mehd` holds the length. Then a 64-bit box size and a last box sized 0.
  const ftyp = box('ftyp', Buffer.from('isom\0\0\0\0'));
  const unsaid = box('mvhd', Buffer.alloc(4), Buffer.alloc(8), u32(1000), u32(0), Buffer.alloc(80));
  assert.equal(mp4Ms(at('frag.mp4', Buffer.concat([ftyp, box('moov', unsaid, box('mvex', box('mehd', Buffer.alloc(4), u32(12_000))))]))), 12_000);
  assert.equal(mp4Ms(at('nomehd.mp4', Buffer.concat([ftyp, box('moov', unsaid)]))), null, 'no length anywhere');
  const large = Buffer.concat([u32(1), Buffer.from('free'), Buffer.from([0, 0, 0, 0, 0, 0, 0, 24]), Buffer.alloc(8)]);
  const moov = box('moov', box('mvhd', Buffer.alloc(4), Buffer.alloc(8), u32(1000), u32(7000), Buffer.alloc(80)));
  assert.equal(mp4Ms(at('large.mp4', Buffer.concat([ftyp, large, moov]))), 7000, 'a 64-bit size is stepped over');
  assert.equal(mp4Ms(at('zero.mp4', Buffer.concat([ftyp, u32(0), moov.subarray(4)]))), 7000, 'a moov sized 0 runs to the end');
});
