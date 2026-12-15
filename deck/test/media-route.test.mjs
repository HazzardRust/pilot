/**
 * deck-media S1 (spec 1, 11; L3; §3 API table): the upload and the GET, through the deck's real HTTP server on a port and a
 * store of this test's own. A GET finds its file from the URL alone; nothing joins request text onto a folder; nothing
 * here is exempt from the deck secret.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { closeItem, listItems } from '../store.mjs';
import { deckOnAPort, postStored } from '../testUtils.mjs';

const PNG = fs.readFileSync(path.join(import.meta.dirname, '..', 'rune', 'assets', 'icon.png'));
const SECRET = 'media-route-test-secret';
const auth = { authorization: `Bearer ${SECRET}` };

const aThread = () => postStored({ kind: 'question', title: 'Does the picture show?', body: 'Look at it.' });

const upload = (base, item, name, bytes = PNG, headers = auth) =>
  fetch(`${base}/api/media?item=${encodeURIComponent(item)}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream' }, body: bytes });

test('an upload answers 201 with its descriptor, and the GET finds the file from the URL alone', async (t) => {
  const base = await deckOnAPort(t, { secret: SECRET });
  const thread = aThread();

  const answer = await upload(base, thread.id, 'shot.png');
  assert.equal(answer.status, 201);
  const file = await answer.json();
  assert.equal(file.url, `/media/${thread.id}/${file.id}.png`);

  const got = await fetch(`${base}${file.url}`, { headers: auth });
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(got.headers.get('cache-control'), 'private, max-age=31536000, immutable');
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), PNG);
});

test('a GET with no secret is 401, and one outside the layout is 404', async (t) => {
  const base = await deckOnAPort(t, { secret: SECRET });
  const thread = aThread();
  const file = await (await upload(base, thread.id, 'shot.png')).json();

  assert.equal((await fetch(`${base}${file.url}`)).status, 401);
  assert.equal((await upload(base, thread.id, 'shot.png', PNG, {})).status, 401, 'the upload is behind the secret too');
  for (const bad of [
    `/media/${thread.id}/..%2F..%2Fdeck.json`,
    `/media/${thread.id}/%2E%2E/deck.secret`,
    `/media/..%2F${thread.id}/${file.id}.png`,
    `/media/${thread.id}/med_000000000000.png`,
    `/media/${thread.id}/${file.id}.json`,
    `/media/${thread.id}/${file.id}.png/x`,
  ]) {
    const got = await fetch(`${base}${bad}`, { headers: auth });
    assert.equal(got.status, 404, bad);
  }
});

test('the upload refuses in plain sentences: a closed thread, no item, a cross-site page, a lie about the kind', async (t) => {
  const base = await deckOnAPort(t, { secret: SECRET });
  const thread = aThread();
  closeItem(thread.id);

  const closed = await upload(base, thread.id, 'shot.png');
  assert.equal(closed.status, 409);
  assert.deepEqual(await closed.json(), { error: 'This thread is closed. Reopen it to attach.' });

  assert.equal((await upload(base, 'itm_000000000000', 'shot.png')).status, 404);
  assert.equal((await upload(base, aThread().id, 'shot.png', PNG, { ...auth, origin: 'http://evil.example' })).status, 403);
  const lie = await upload(base, aThread().id, 'evil.png', Buffer.from('<html></html>'));
  assert.equal(lie.status, 415);
  assert.deepEqual(await lie.json(), { error: 'evil.png is not a PNG: its contents are not a kind the deck shows.' });
});

test('a file over the size cap reads its sentence, not a dropped connection (E2)', async (t) => {
  const base = await deckOnAPort(t, { secret: SECRET });
  const big = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]);

  const answer = await upload(base, aThread().id, 'huge.png', big);

  assert.equal(answer.status, 413);
  assert.deepEqual(await answer.json(), { error: 'huge.png is 6 MB. Images can be at most 5 MB.' });
});

test('a reply sends its files by id, and a fifth id is refused with nothing posted', async (t) => {
  const base = await deckOnAPort(t, { secret: SECRET });
  const thread = aThread();
  const ids = [];
  for (let at = 0; at < 5; at += 1) ids.push((await (await upload(base, thread.id, `p${at}.png`)).json()).id);
  const reply = (files) =>
    fetch(`${base}/reply`, { method: 'POST', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual', body: new URLSearchParams({ id: thread.id, text: '', files }) });

  const five = await reply(ids.join(','));
  assert.equal(five.status, 400);
  assert.match(await five.text(), /A reply takes at most 4 files\./);
  assert.equal(listItems().find((item) => item.id === thread.id).replies.length, 0);

  assert.equal((await reply(ids.slice(0, 2).join(','))).status, 303);
  const said = listItems().find((item) => item.id === thread.id).replies.at(-1);
  assert.deepEqual(said.files.map((file) => file.id), ids.slice(0, 2));
  assert.equal(said.text, '');
});
