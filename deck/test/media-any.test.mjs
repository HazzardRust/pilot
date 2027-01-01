/**
 * paste-files S2 (spec 4, 5, 6; ADR 0318): the deck takes any bytes, stores them as they came and only ever hands them
 * back. Files go in through `ingest` or the real HTTP server, into a store of each test's own.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';

import { LIMITS, claimedKind, limitRefusal, sniff } from '../media-limits.mjs';
import { mediaLines } from '../media-lines.mjs';
import { ingest, openMedia, parseMediaUrl } from '../media-store.mjs';
import { deckOnAPort, postStored, tempDeck } from '../testUtils.mjs';
import { renderFiles } from '../ui/render-media.mjs';

const MB = 1024 * 1024;
const zipEntry = (name) => {
  const header = Buffer.alloc(30);
  header.write('PK\x03\x04', 'latin1');
  header.writeUInt16LE(name.length, 26);
  return Buffer.concat([header, Buffer.from(name)]);
};
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'); // all ASCII, so text but for its first bytes
const ZIP = zipEntry('a.txt');
const DOCX = zipEntry('[Content_Types].xml');
const EXE = Buffer.concat([Buffer.from('MZ\x90\0\x03\0\0\0', 'latin1'), Buffer.alloc(120)]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic\0\0\0\0mif1heic', 'latin1')]);
const UTF16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('saved by Notepad\r\n', 'utf16le')]);
const HTML = Buffer.from('<html><script>alert(1)</script></html>');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
const box = (type, body) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8); head.write(type, 4, 'latin1'); return Buffer.concat([head, body]); };
const mvhd = Buffer.alloc(100);
mvhd.writeUInt32BE(1000, 12); // ticks a second
mvhd.writeUInt32BE(5000, 16); // 5 s
const MP4 = Buffer.concat([box('ftyp', Buffer.from('isom\0\0\0\0', 'latin1')), box('moov', box('mvhd', mvhd))]);

const aThread = () => postStored({ kind: 'question', title: 'Does the file come back?', body: 'Look.' }).id;
const upload = (owner, bytes, name, by = 'user') =>
  ingest(owner, { bytes: Readable.from((function* chunks() { for (let at = 0; at < bytes.length; at += 64 * 1024) yield bytes.subarray(at, at + 64 * 1024); })()), length: bytes.length, name }, by);
const onDisk = (file) => { const at = parseMediaUrl(file.url); return openMedia(at.owner, `${at.id}.${at.ext}`).path; };
const held = (dir, owner) => { const folder = path.join(dir, 'media', owner); return fs.existsSync(folder) ? fs.readdirSync(folder) : []; };
const refusedAs = (status, said) => (err) => { assert.deepEqual({ status: err.status, said: err.said }, { status, said }); return true; };

test('any bytes are taken, byte for byte, under an extension read from them', async (t) => {
  tempDeck(t);
  const owner = aThread();
  for (const [name, bytes, ext, type] of [
    ['spec.pdf', PDF, 'pdf', 'application/pdf'],
    ['logs.zip', ZIP, 'zip', 'application/zip'],
    ['letter.docx', DOCX, 'zip', 'application/zip'],
    ['setup.exe', EXE, 'bin', 'application/octet-stream'],
    ['photo.heic', HEIC, 'bin', 'application/octet-stream'],
    ['notepad.txt', UTF16, 'bin', 'application/octet-stream'],
  ]) {
    const file = await upload(owner, bytes, name);
    assert.deepEqual({ name: file.name, type: file.type, ext: parseMediaUrl(file.url).ext }, { name, type, ext });
    assert.deepEqual(fs.readFileSync(onDisk(file)), bytes, name);
  }
});

test('a stored name holds no direction mark, so `x[mark]gnp.exe` never reads as a picture, and marks alone are no name (E17)', async (t) => {
  const dir = tempDeck(t);
  const owner = aThread();
  for (const by of ['user', 'pilot']) assert.equal((await upload(owner, HTML, 'x\u202egnp.\u2066txt\u200f', by)).name, 'xgnp.txt', by);
  const before = held(dir, owner);
  await assert.rejects(upload(owner, EXE, '\u202e \u2069'), refusedAs(400, 'That file has no name the deck can show.'));
  assert.deepEqual(held(dir, owner), before);
});

test('a name claiming a kind the deck shows is refused when its bytes deny it (E13)', () => {
  assert.deepEqual(limitRefusal('shot.png', EXE.length, sniff(EXE), claimedKind('shot.png')), { status: 415, said: 'shot.png is not a PNG: its contents are not a kind the deck shows.' });
});

test('a file is taken up to 50 MB, and the ticket keeps its 200 MB (E12, E14, E20)', async (t) => {
  const dir = tempDeck(t);
  const owner = aThread();
  const big = Buffer.alloc(50 * MB + 1);
  PDF.copy(big);

  await assert.rejects(upload(owner, Buffer.alloc(0), 'none.pdf'), refusedAs(400, 'none.pdf is empty.'));
  await assert.rejects(upload(owner, big, 'big.pdf'), refusedAs(413, 'big.pdf is 50 MB. Files can be at most 50 MB.'));
  assert.deepEqual(held(dir, owner), []);
  assert.equal((await upload(owner, big.subarray(0, 50 * MB), 'edge.pdf')).bytes, 50 * MB);

  const full = aThread();
  const folder = path.join(dir, 'media', full);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'med_00000000000f.bin'), '');
  fs.truncateSync(path.join(folder, 'med_00000000000f.bin'), LIMITS.perOwner - 3 * MB);
  const two = big.subarray(0, 2 * MB);
  const results = await Promise.allSettled([upload(full, two, 'a.pdf'), upload(full, two, 'b.pdf')]);
  assert.deepEqual(results.map((each) => each.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(results.find((each) => each.status === 'rejected').reason.said, 'This ticket already holds 200 MB of media; it frees when the ticket closes.');
});

test('an agent may not attach a download-only file (E15)', async (t) => {
  const dir = tempDeck(t);
  const owner = aThread();

  await assert.rejects(upload(owner, ZIP, 'logs.zip', 'pilot-qa'), refusedAs(415, "logs.zip can't be attached by an agent. Allowed: PNG, JPEG, GIF, WebP, MP4, text."));
  assert.deepEqual(held(dir, owner), []);
  assert.ok((await upload(owner, HTML, 'page.html', 'pilot-qa')).id, 'text is still taken');
  assert.equal((await upload(owner, MP4, 'run.mp4', 'pilot-qa')).type, 'video/mp4', 'and a recording');
});

test("an agent's file never keeps an ending that could run, and the user's keeps its own", async (t) => {
  tempDeck(t);
  const owner = aThread();
  const png = fs.readFileSync(path.join(import.meta.dirname, '..', 'rune', 'assets', 'icon.png'));
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
  const script = Buffer.from('@echo off\n');
  for (const [name, bytes, by, shown] of [
    ['fix.bat', script, 'pilot-qa', 'fix.bat.txt'],
    ['fix.BAT. .', script, 'pilot-qa', 'fix.BAT.txt'], // Windows drops trailing dots and spaces when it saves
    ['tool.jar', Buffer.concat([png, ZIP]), 'pilot-qa', 'tool.jar.png'],
    ['run.log', script, 'pilot-qa', 'run.log'],
    ['RUN.LOG', script, 'pilot-qa', 'RUN.LOG'],
    ['Makefile', script, 'pilot-qa', 'Makefile'],
    ['photo.jpeg', jpg, 'pilot-qa', 'photo.jpeg'],
    ['run.mp4', MP4, 'pilot-qa', 'run.mp4'],
    ['fix.bat', script, 'user', 'fix.bat'],
  ]) assert.equal((await upload(owner, bytes, name, by)).name, shown, `${name} from ${by}`);
});

test('a download-only file is always an attachment, and HTML and SVG are plain text', async (t) => {
  const base = await deckOnAPort(t);
  const item = aThread();
  for (const [name, bytes, type, disposition] of [
    ['spec.pdf', PDF, 'application/octet-stream', 'attachment'],
    ['setup.exe', EXE, 'application/octet-stream', 'attachment'],
    ['page.html', HTML, 'text/plain; charset=utf-8', null],
    ['drawing.svg', SVG, 'text/plain; charset=utf-8', null],
  ]) {
    const sent = await fetch(`${base}/api/media?item=${item}&name=${name}`, { method: 'POST', body: bytes });
    assert.equal(sent.status, 201, name);
    const { url } = await sent.json();
    for (const [status, init] of [[200, {}], [200, { method: 'HEAD' }], [206, { headers: { range: 'bytes=0-3' } }]]) {
      const got = await fetch(`${base}${url}`, init);
      await got.arrayBuffer();
      const said = Object.fromEntries(['content-type', 'content-disposition', 'x-content-type-options', 'content-security-policy'].map((header) => [header, got.headers.get(header)]));
      assert.equal(got.status, status, name);
      assert.deepEqual(said, { 'content-type': type, 'content-disposition': disposition, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox" }, `${name} ${JSON.stringify(init)}`);
    }
  }
});

test('the page links a download-only file as a download, and a text file with a download beside it (E17)', () => {
  const draw = (name, type, ext) => renderFiles([{ id: 'med_0123456789ab', type, name, bytes: 2048, url: `/media/itm_0123456789ab/med_0123456789ab.${ext}` }]);
  const url = (ext) => `/media/itm_0123456789ab/med_0123456789ab.${ext}`;

  for (const ext of ['pdf', 'zip', 'bin']) {
    const html = draw(`a.${ext}`, 'text/html', ext); // the url's extension decides, never the stored type
    assert.ok(html.includes(`<a class="file" href="${url(ext)}" download="a.${ext}"`), html);
    assert.doesNotMatch(html, /target=/);
  }
  const text = draw('page.html', 'text/plain; charset=utf-8', 'txt');
  assert.ok(text.includes(`<a class="file" href="${url('txt')}" target="_blank" rel="noopener">page.html (2 KB)</a>`), text);
  assert.ok(text.includes(`<a class="download" href="${url('txt')}" download="page.html"`), text);

  const hostile = draw('"><b>x.exe', 'application/octet-stream', 'bin');
  assert.ok(hostile.includes('download="&quot;&gt;&lt;b&gt;x.exe"'), hostile);
  assert.doesNotMatch(hostile, /<b>/);
});

test('an agent reads one line of a download-only file and none of its contents (E16, E17)', async (t) => {
  tempDeck(t);
  const owner = aThread();
  for (const [name, head, type] of [['spec.pdf', PDF, 'application/pdf'], ['logs.zip', ZIP, 'application/zip']]) {
    const bytes = Buffer.alloc(50 * MB, 'MARKER-7f3a ');
    head.copy(bytes);
    const file = await upload(owner, bytes, name);
    const at = onDisk(file);

    assert.equal(mediaLines([file]), `[file] ${at} · ${name} · ${type} · 50 MB`);
    assert.equal(mediaLines([{ ...file, name: 'a\nb\u202e · text.pdf' }]), `[file] ${at} · a b - text.pdf · ${type} · 50 MB`);
    fs.rmSync(at);
    assert.equal(mediaLines([file]), `[file removed] ${name}`);
  }
});
