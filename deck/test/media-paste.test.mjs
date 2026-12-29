/**
 * paste-files S1 (§2.1 E1 E4 E5 E6 E8 E11): what a paste into a web reply box attaches, through `pasteFiles` on a
 * stand-in form, and that the page's two limits are the deck's own. What a browser puts in a copy is the slice's live look.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { KINDS, LIMITS } from '../media-limits.mjs';
import { mediaLines } from '../media-lines.mjs';
import { ingest } from '../media-store.mjs';
import { postStored, tempDeck } from '../testUtils.mjs';
import { install as installInPlace } from '../ui/js/inplace.mjs';
import { LONG_TEXT, MAX_BYTES, dropFiles, pasteFiles } from '../ui/js/media.mjs';
import { install as installReply } from '../ui/js/reply.mjs';

/** The least element `media.mjs` touches. */
const anElement = () => ({
  children: [], listeners: {}, parentNode: null, textContent: '', value: '',
  get firstChild() { return this.children[0] ?? null; },
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
  insertBefore(child) { return this.appendChild(child); },
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; },
  setAttribute() {},
  removeAttribute() {},
  hasAttribute: () => false,
  addEventListener(type, run) { this.listeners[type] = run; },
});

/** A reply form taking files, or with `ready` false one as the page draws it, on a deck that takes every upload; `calls` is what reached it. */
function aBox(ready = true) {
  const calls = [];
  const fetch = async (url, { method, headers, body }) => {
    calls.push({ url, method, headers, body });
    return { status: 201, json: async () => ({ id: `med_${calls.length}` }) };
  };
  const form = anElement();
  form.ownerDocument = { createElement: anElement, defaultView: { fetch, AbortController, File, Blob } };
  const id = { value: 'itm_0123456789ab' };
  form.querySelector = (selector) => (selector === 'input[name="id"]' ? id : null);
  form.querySelectorAll = () => [];
  if (ready) dropFiles(form);
  return { form, calls };
}

const aFile = (name, body = 'x', type = 'image/png') => new File([body], name, { type, lastModified: 1 });
/** A file that says it is `size` bytes, holding none of them. */
const sized = (name, size) => Object.defineProperty(aFile(name), 'size', { value: size });
/** What a paste event carries: files as items, and text beside them. */
const copy = (files, text = '') => ({
  types: [...(text ? ['text/plain'] : []), ...(files.length ? ['Files'] : [])],
  items: [...(text ? [{ kind: 'string', type: 'text/plain', getAsFile: () => null }] : []), ...files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file }))],
  getData: (type) => (type === 'text/plain' ? text : ''),
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const chipsOf = (form) => form.deckMedia.chips.map((chip) => ({ name: chip.name, size: chip.size, state: chip.state, why: chip.why.textContent }));
const names = (form) => form.deckMedia.chips.map((chip) => chip.name);

test('a pasted file makes the same upload and chip as the same file dropped', async () => {
  const file = aFile('report.txt', 'words', 'text/plain');
  const dropped = aBox();
  dropped.form.listeners.drop({ preventDefault() {}, dataTransfer: copy([file]) });
  const pasted = aBox();

  assert.equal(pasteFiles(pasted.form, copy([file])), true);

  await settled();
  assert.equal(pasted.calls.length, 1);
  assert.equal(pasted.calls[0].body, file);
  assert.deepEqual(pasted.calls, dropped.calls);
  assert.deepEqual(chipsOf(pasted.form), chipsOf(dropped.form));
  assert.equal(pasted.form.deckMedia.field.value, 'med_1');
});

test('Ctrl+V in a box nothing was dragged over attaches a file and keeps it from the box, and leaves short text to the box', () => {
  const { form, calls } = aBox(false);
  const listeners = {};
  installInPlace({ document: { addEventListener: (type, run) => { listeners[type] = run; } } }, () => {}, () => {});
  const paste = (clipboardData) => {
    let prevented = false;
    listeners.paste({ target: { closest: (selector) => (selector === 'form[action="/reply"]' ? form : null) }, clipboardData, preventDefault() { prevented = true; } });
    return prevented;
  };

  assert.equal(paste(copy([], 'words')), false);
  assert.equal(calls.length, 0);
  assert.equal(paste(copy([aFile('report.txt')])), true);
  assert.equal(calls.length, 1);
  assert.deepEqual(names(form), ['report.txt']);
});

test('text wins over a lone picture, never over copied files; an empty copy is nothing (E1, E11)', () => {
  const cells = aBox();
  assert.equal(pasteFiles(cells.form, copy([aFile('image.png')], 'a\tb')), false);
  assert.equal(pasteFiles(cells.form, copy([])), false);
  assert.deepEqual(names(cells.form), []);

  const files = aBox();
  assert.equal(pasteFiles(files.form, copy([aFile('photo.png')], 'photo.png')), true);
  assert.equal(pasteFiles(files.form, copy([aFile('image.png')], 'image.png')), true, 'macOS: the text is the name of the file');
  assert.equal(pasteFiles(files.form, copy([aFile('a.png'), aFile('b.png')], 'a.png\nb.png')), true);
  assert.deepEqual(names(files.form), ['photo.png', 'image.png', 'a.png', 'b.png']);
});

test('a file the browser cannot hand over leaves a note, pasted or dropped, and never costs the text or the files beside it', () => {
  const unread = { type: 'image/png' }; // a copy whose picture could not be read: listed, with no file behind it
  const withUnread = (files, text) => {
    const transfer = copy([...files, unread], text);
    transfer.items.at(-1).getAsFile = () => null;
    return transfer;
  };
  const note = (form) => form.deckMedia.note.textContent;
  const says = 'A file could not be read. Paste or drop it again.';

  const pasted = aBox();
  assert.equal(pasteFiles(pasted.form, withUnread([])), true);
  assert.equal(note(pasted.form), says);
  assert.equal(pasteFiles(pasted.form, copy([aFile('image.png')])), true);
  assert.equal(note(pasted.form), '', 'the next paste clears it');

  const dropped = aBox();
  dropped.form.listeners.drop({ preventDefault() {}, dataTransfer: withUnread([aFile('a.png')]) });
  assert.deepEqual(names(dropped.form), ['a.png']);
  assert.equal(note(dropped.form), says);
  pasteFiles(dropped.form, withUnread([aFile('b.png'), aFile('c.png'), aFile('d.png'), aFile('e.png')]));
  assert.equal(note(dropped.form), `A reply takes at most 4 files. ${says}`);

  const cells = aBox();
  assert.equal(pasteFiles(cells.form, withUnread([], 'a\tb')), false, 'the text is left to the box');
  assert.equal(pasteFiles(cells.form, withUnread([], 'x'.repeat(4097))), true);
  assert.deepEqual(names(cells.form), ['pasted-text-1.txt']);
  assert.equal(note(cells.form), '');

  // A lone picture stays one with an unread item beside it.
  const lone = aBox();
  assert.equal(pasteFiles(lone.form, withUnread([aFile('image.png')], 'a\tb')), false);
  assert.equal(pasteFiles(lone.form, withUnread([aFile('image.png')])), true);
  assert.deepEqual(names(lone.form), ['pasted-image-1.png']);
  assert.equal(note(lone.form), says);
});

test('text over 4,096 bytes of UTF-8 becomes a file holding it exactly (E8)', async () => {
  const { form, calls } = aBox();
  const whole = 'é'.repeat(2048);
  assert.equal(pasteFiles(form, copy([], whole)), false);
  assert.deepEqual(names(form), []);

  const long = `${whole.slice(0, -1)}\r\nx`; // 4,097 bytes, with a line break to keep
  assert.equal(pasteFiles(form, copy([], long)), true);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url, 'http://deck').searchParams.get('name'), 'pasted-text-1.txt');
  assert.equal(calls[0].body.size, 4097);
  assert.equal(await calls[0].body.text(), long);

  assert.equal(pasteFiles(form, copy([aFile('image.png')], long)), true, 'many copied cells');
  assert.deepEqual(names(form), ['pasted-text-1.txt', 'pasted-text-2.txt']);
});

test('pasted pictures are numbered, and a number is free again once its chip is removed (E6)', () => {
  const { form } = aBox();
  for (let n = 0; n < 2; n += 1) assert.equal(pasteFiles(form, copy([aFile('image.png')])), true);
  assert.deepEqual(names(form), ['pasted-image-1.png', 'pasted-image-2.png']);

  form.deckMedia.chips[0].actions.children.find((button) => button.textContent === 'Remove').listeners.click();
  pasteFiles(form, copy([aFile('image.png')]));
  pasteFiles(form, copy([aFile('holiday.png')]));
  assert.deepEqual(names(form), ['pasted-image-2.png', 'pasted-image-1.png', 'holiday.png']);
});

test('one byte over 50 MB, the same file again and a fifth file are never uploaded (E4, E5)', () => {
  const { form, calls } = aBox();
  pasteFiles(form, copy([sized('edge.zip', MAX_BYTES)]));
  pasteFiles(form, copy([sized('big.zip', MAX_BYTES + 1)]));
  pasteFiles(form, copy([sized('edge.zip', MAX_BYTES)]));
  assert.deepEqual(chipsOf(form).slice(1).map(({ state, why }) => ({ state, why })), [
    { state: 'refused', why: 'big.zip is 50 MB. Files can be at most 50 MB.' },
    { state: 'refused', why: 'edge.zip is already attached.' },
  ]);

  pasteFiles(form, copy([aFile('b.png'), aFile('c.png'), aFile('d.png'), aFile('e.png')]));
  assert.equal(form.deckMedia.note.textContent, 'A reply takes at most 4 files.');
  assert.equal(pasteFiles(form, copy([], 'x'.repeat(4097))), true, 'a fifth long text is kept out of the box too (A11)');
  assert.deepEqual(calls.map((call) => new URL(call.url, 'http://deck').searchParams.get('name')), ['edge.zip', 'b.png', 'c.png', 'd.png']);
});

test('the chips come after the send row in the page, so Tab from the box meets the send buttons first (spec 8)', () => {
  const [box, options, row] = [anElement(), anElement(), anElement()];
  const form = Object.assign(anElement(), {
    children: [box, options, row],
    insertBefore(child, before) { this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child); },
    ownerDocument: { createElement: anElement, defaultView: {} },
    querySelector: (selector) => (selector === '.send' ? row : null),
    querySelectorAll: () => [],
  });
  dropFiles(form);
  assert.deepEqual(form.children.slice(0, 3), [box, options, row], 'nothing stands between the box, its options and the send row');
  assert.ok(form.children.includes(form.deckMedia.list));
});

/** The web chat's form, whose Send is a `choice` button `reply.mjs` posts, or with `thread` a thread's, which `inplace.mjs` posts; `answer` is what the deck says to each post. */
function aChat(answer = async () => ({ type: 'opaqueredirect' }), thread = false) {
  const { form } = aBox();
  form.getAttribute = (name) => ({ action: '/reply', 'data-in-place': thread ? '' : null })[name] ?? null;
  form.deckMedia.field.getAttribute = () => 'hidden';
  form.querySelectorAll = (selector) => (selector.startsWith('input[name], textarea[name]') ? [form.deckMedia.field] : []);
  form.posted = 0;
  form.submit = () => { form.posted += 1; };
  const listeners = {};
  const sent = [];
  const classList = { add() {}, remove() {} };
  const install = thread ? (env, settle) => installInPlace(env, () => {}, settle) : installReply;
  install({
    document: { addEventListener: (type, run) => { listeners[type] = run; }, createElement: () => ({ classList }) },
    fetch: (url, { body }) => {
      sent.push(new URLSearchParams(body).get('files'));
      return answer();
    },
    URLSearchParams,
  }, () => {});
  const send = { name: thread ? '' : 'choice', value: '', classList, closest: () => null, blur() {}, focus() {} };
  const press = () => {
    listeners.submit({ target: form, submitter: send, preventDefault() {} });
    return settled();
  };
  return { form, sent, press };
}

test("the web chat's Send, a `choice` button, sends pasted and dropped files once, and none while one uploads", async () => {
  for (const [how, attach] of [
    ['pasted', (form, file) => pasteFiles(form, copy([file]))],
    ['dropped', (form, file) => form.listeners.drop({ preventDefault() {}, dataTransfer: copy([file]) })],
  ]) {
    const { form, sent, press } = aChat();

    attach(form, aFile('report.txt'));
    await press(); // while it uploads: an undone option press can turn the buttons back on
    assert.deepEqual(sent, [], `${how}: a Send waits for the upload`);
    await press();
    await press();
    assert.deepEqual(sent, ['med_1', ''], `${how}: the second Send carries no file`);
    assert.deepEqual(names(form), [], how);
  }
});

test('a sent reply takes its red chips with it, in a thread and in the chat, so the page can draw it', async () => {
  for (const thread of [true, false]) {
    for (const files of [[aFile('report.txt')], []]) {
      const { form, sent, press } = aChat(undefined, thread);
      pasteFiles(form, copy([...files, sized('big.zip', MAX_BYTES + 1)]));
      await settled();
      await press();
      assert.deepEqual(sent, [files.length ? 'med_1' : '']);
      assert.deepEqual(names(form), [], `${thread ? 'thread' : 'chat'}, ${files.length} taken`);
    }
  }
});

test("two quick Sends in the web chat make one post, and a refused or failed one lets the next go out", async () => {
  const stale = { type: 'basic', ok: false, status: 400, text: async () => 'Not saved: press again.' };
  const answers = [async () => stale, () => Promise.reject(new TypeError('Failed to fetch')), async () => ({ type: 'opaqueredirect' })];
  const { form, sent, press } = aChat(() => answers.shift()());
  pasteFiles(form, copy([aFile('report.txt')]));
  await settled();

  press();
  await press();
  assert.deepEqual(sent, ['med_1'], 'the second press waits for the first');

  press();
  await press();
  assert.deepEqual(sent, ['med_1', 'med_1'], 'after a refusal a new Send goes out, once, with the file it kept');
  assert.equal(form.posted, 1, 'the one that never arrived is posted by the form itself');

  await press();
  assert.equal(sent.length, 3, 'and that ending lets go too');
  assert.deepEqual(names(form), []);
});

test('a reply that fails keeps the page while the box holds a file it did not carry, and loads it as before when it holds none', async () => {
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));
  const refused = async () => ({ type: 'basic', ok: false, status: 403 });
  const explained = async () => ({ type: 'basic', ok: false, status: 400, text: async () => 'no such item' });
  const uploads = {
    uploading: () => new Promise(() => {}),
    stopped: lost, // the cut that lost the reply took the upload too, and Retry is on its chip
    taken: async () => ({ status: 201, json: async () => ({ id: 'med_2' }) }),
  };
  for (const thread of [true, false]) {
    for (const [how, answer, says] of [['no answer', lost, /may not have got through/], ['a 403', refused, /may not have got through/], ['a 400', explained, /no such item/]]) {
      for (const [state, upload] of [['none', null], ...Object.entries(uploads)]) {
        const where = `${thread ? 'thread' : 'chat'}, ${how}, ${state}`;
        let fail;
        const gate = new Promise((resolve) => { fail = resolve; });
        const answers = [() => gate.then(answer), async () => ({ type: 'opaqueredirect' })];
        const { form, sent, press } = aChat(() => answers.shift()(), thread);
        pasteFiles(form, copy([aFile('first.txt')]));
        await settled();

        await press();
        if (upload) {
          form.ownerDocument.defaultView.fetch = upload;
          pasteFiles(form, copy([aFile('later.txt')]));
          await settled();
        }
        fail();
        await settled();

        assert.equal(form.posted, upload ? 0 : 1, where);
        if (!upload) continue;
        assert.deepEqual(names(form), ['first.txt', 'later.txt'], where);
        assert.match(form.children.at(-1).textContent, says, where);
        if (state !== 'taken') continue;
        await press();
        assert.deepEqual(sent, ['med_1', 'med_1,med_2'], `${where}: Send works again`);
      }
    }
  }
});

test("the page's limits are the deck's: the text an agent gets whole, and the largest kind", async (t) => {
  const dir = tempDeck(t);
  const owner = postStored({ kind: 'question', title: 'What does the log say?', body: 'Look.' }).id;
  const lines = async (size) => {
    const source = path.join(dir, `${size}.txt`);
    fs.writeFileSync(source, 'a'.repeat(size));
    return mediaLines([await ingest(owner, { path: source, name: 'notes.txt' }, 'user')]);
  };
  assert.ok((await lines(LONG_TEXT)).includes('a'.repeat(LONG_TEXT)), 'whole');
  assert.match(await lines(LONG_TEXT + 1), /first 20 lines/);

  assert.equal(MAX_BYTES, Math.max(...Object.values(KINDS).map(({ kind }) => LIMITS[kind])));
});
