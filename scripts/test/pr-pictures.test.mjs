/**
 * The rules a PR picture meets before it may leave the machine (pr-screenshots spec 2, 6, 9; E1-E5, E11, E12), through
 * `chosenPictures`, and the block the set is shown in. Each test has a run folder of its own.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { chosenPictures, keptAddresses, picturesBlock } from '../pr-pictures.mjs';

const PNG = fs.readFileSync(new URL('../../deck/test/fixtures/png/drawn.png', import.meta.url));

/** A run folder whose `pr-pictures` holds `list` (null for none) and `files`, each name with its bytes. */
function runDir(t, list, files = { 'a.png': PNG }) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pr-pictures-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const folder = path.join(dir, 'pr-pictures');
  fs.mkdirSync(folder);
  if (list !== null) fs.writeFileSync(path.join(folder, 'list.md'), list);
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), bytes);
  return { dir, folder };
}

const refusedFor = (dir, why) => assert.match(chosenPictures(dir).refused ?? 'not refused', why);
/** Makes a link, or skips where this machine lets no test make one. */
function linked(t, target, at, type) {
  try {
    fs.symlinkSync(target, at, type);
    return true;
  } catch (err) {
    if (err.code !== 'EPERM') throw err;
    t.skip('this machine makes no file symlink');
    return false;
  }
}

test('no list, or an empty one, is no pictures', (t) => {
  const { dir } = runDir(t, ' \r\n\n');
  const none = { pictures: [], key: '' };
  assert.deepEqual(chosenPictures(dir), none);
  assert.deepEqual(chosenPictures(runDir(t, null).dir), none, 'pictures nobody listed');
  assert.deepEqual(chosenPictures(path.join(dir, 'nowhere')), none);
  assert.equal(picturesBlock(none, []), '');
});

test('a chosen set comes back in order, its real names left out', (t) => {
  const gif = Buffer.from('GIF89a and the rest');
  const list = '\uFEFF![The list, empty](a.png)\r\n\r\n![The list, full](secret client.gif)\r\n![The list, empty](a.png)\r\n';
  const chosen = chosenPictures(runDir(t, list, { 'a.png': PNG, 'secret client.gif': gif }).dir);
  assert.deepEqual(chosen.pictures.map(({ name, caption }) => [name, caption]), [['picture-1.png', 'The list, empty'], ['picture-2.gif', 'The list, full'], ['picture-3.png', 'The list, empty']]);
  assert.deepEqual(chosen.pictures[1].bytes, gif);
  assert.match(chosen.key, /^[0-9a-f]{16}$/);
});

test('the key follows the captions, the bytes and the order', (t) => {
  const keyOf = (list, files) => chosenPictures(runDir(t, list, files).dir).key;
  const files = { 'a.png': PNG, 'b.png': Buffer.concat([PNG, Buffer.from('b')]) };
  const keys = ['![x](a.png)\n![y](b.png)', '![y](b.png)\n![x](a.png)', '![y](a.png)\n![x](b.png)', '![x](a.png)'].map((list) => keyOf(list, files));
  assert.equal(new Set(keys).size, 4);
  assert.equal(keyOf('![x](renamed.png)', { 'renamed.png': PNG }), keys[3], 'the file name is no part of it');
});

test('only images in the folder leave', (t) => {
  refusedFor(runDir(t, '![x](a.png)\n'.repeat(4)).dir, /^at most 3/);
  refusedFor(runDir(t, '![x](big.png)', { 'big.png': Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]) }).dir, /^big\.png is 5(\.\d)? MB, at most 5 MB$/);
  refusedFor(runDir(t, '![x](shot.png)', { 'shot.png': 'plain text' }).dir, /^shot\.png is not an image$/);
  refusedFor(runDir(t, '![x](a.png)\n![y](gone.png)').dir, /^gone\.png is not a file in the pr-pictures folder$/);

  const { dir, folder } = runDir(t, '![x](../x.png)');
  fs.writeFileSync(path.join(dir, 'x.png'), PNG);
  const listed = (name) => fs.writeFileSync(path.join(folder, 'list.md'), `![x](${name})`);
  refusedFor(dir, /is not a file in/);
  for (const name of ['..\\x.png', path.join(dir, 'x.png'), path.join(folder, 'a.png'), 'sub/a.png', 'a.png:stream', 'sub', '.', '..']) {
    fs.mkdirSync(path.join(folder, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'sub', 'a.png'), PNG);
    listed(name);
    refusedFor(dir, /is not a file in/);
  }
});

test('a junction as the folder is refused', (t) => {
  const { folder } = runDir(t, '![x](a.png)');
  const { dir } = runDir(t, null, {});
  fs.rmdirSync(path.join(dir, 'pr-pictures'));
  fs.symlinkSync(folder, path.join(dir, 'pr-pictures'), 'junction');
  refusedFor(dir, /^pr-pictures is a link or a file, not a folder$/);
});

test('a symlink as a picture or as the list is refused', (t) => {
  const { dir, folder } = runDir(t, '![x](link.png)');
  if (!linked(t, path.join(folder, 'a.png'), path.join(folder, 'link.png'), 'file')) return;
  refusedFor(dir, /^link\.png is not a file in/);
  const other = runDir(t, null);
  linked(t, path.join(folder, 'list.md'), path.join(other.folder, 'list.md'), 'file');
  refusedFor(other.dir, /^list\.md is not a file in/);
});

test('a caption is public text', (t) => {
  for (const [caption, why] of [
    ['The screen of src/app.mjs', /a path/], ['Saved under C:\\work', /Windows path/], ['For itm_0123abcd', /an item id/],
    ['Kept in D:/Clients/Acme/build', /a path/], ['The log at /srv/acme-client/build', /a path/], ['On //srv/acme-client/build', /a path/], ['See https://evil.example/x', /a web address/], ['See www.evil.example', /a web address/],
    ['x'.repeat(121), /121 characters, at most 120/], ['# The list', /heading/], [' ', /empty/],
    ['A <b>bold</b> list', /^line 1 of list\.md/], ['A [link', /^line 1/], ['A `code` list', /^line 1/], ['~~~ before', /^line 1/], ['a\u2028b', /^line 1/],
  ]) refusedFor(runDir(t, `![${caption}](a.png)`).dir, why);
  for (const line of ['a.png', '![x](a.png) and more', '![](a.png)', '[x](a.png)']) refusedFor(runDir(t, `\n${line}`).dir, /^line 2 of list\.md/);
  for (const caption of ['x'.repeat(120), 'Shown and/or hidden, 3 / 4 done']) assert.equal(chosenPictures(runDir(t, `![${caption}](a.png)`).dir).pictures?.length, 1, caption);
  const token = `ghp_${'a1'.repeat(18)}`;
  assert.equal(chosenPictures(runDir(t, `![Signed in with ${token}](a.png)`).dir).refused, 'a caption is not for other people: it looks like a GitHub token');
});

test('only this set\'s own https addresses are kept', (t) => {
  const chosen = chosenPictures(runDir(t, '![One](a.png)\n![Two](a.png)').dir);
  const addresses = ['https://github.com/user-attachments/assets/1', 'https://github.com/user-attachments/assets/2'];
  const block = picturesBlock(chosen, addresses);
  const body = `Before.\n\n${block}\n\nAfter ![x](https://example.com/x).\n`;
  assert.deepEqual(keptAddresses(body.replaceAll('\n', '\r\n'), chosen), addresses, 'as GitHub hands a body back');
  assert.equal(keptAddresses(body.replace(addresses[1], './picture-2.png'), chosen), null, 'one was never uploaded');
  assert.equal(keptAddresses(body.replace(addresses[1], 'http://example.com/2'), chosen), null);
  assert.equal(keptAddresses(body.replace('<!-- /pilot:pictures -->', ''), chosen), null, 'cut short');
  assert.equal(keptAddresses(body, { ...chosen, key: '0'.repeat(16) }), null, 'another set');
  assert.equal(keptAddresses(null, chosen), null);
});
