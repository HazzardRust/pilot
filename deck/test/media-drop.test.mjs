/**
 * deck-media S1 (§2a E3 E5 E6 E7 E15 E18): what a drop on the web reply box does, through `dropFiles` on a stand-in form,
 * and how a sent reply draws its files (`renderFiles`). The live look in a real browser is the slice's evidence for how it
 * reads; this file pins the decisions a browser run cannot repeat cheaply: which drops upload and which are refused.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { install as installInPlace } from '../ui/js/inplace.mjs';
import { dropFiles, sentFiles, uploading } from '../ui/js/media.mjs';
import { install as installReply } from '../ui/js/reply.mjs';
import { renderFiles } from '../ui/render-media.mjs';

/** The least element `media.mjs` touches. */
function anElement(tag) {
  const el = {
    tag, children: [], attributes: {}, listeners: {}, parentNode: null, textContent: '', value: '', disabled: false,
    get firstChild() { return this.children[0] ?? null; },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    insertBefore(child) { return this.appendChild(child); },
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    removeAttribute(name) { delete this.attributes[name]; },
    hasAttribute(name) { return name in this.attributes; },
    addEventListener(type, run) { (this.listeners[type] ??= []).push(run); },
    fire(type, event) { for (const run of this.listeners[type] ?? []) run(event); },
  };
  return el;
}

/** A reply form as `renderReplyForm` draws one, on a document whose window's fetch is the test's; `options` are a question's buttons, drawn before Send. */
function aForm(fetch, options = []) {
  const document = { createElement: anElement, defaultView: { fetch, AbortController } };
  const form = anElement('form');
  const id = Object.assign(anElement('input'), { value: 'itm_0123456789ab' });
  const box = anElement('textarea');
  box.setAttribute('required', '');
  const send = Object.assign(anElement('button'), { textContent: 'Send' });
  const buttons = [...options.map(([label, disabled = false]) => Object.assign(anElement('button'), { name: 'choice', value: label, textContent: label, disabled })), send];
  form.ownerDocument = document;
  form.querySelector = (selector) => ({ 'input[name="id"]': id, textarea: box })[selector] ?? null;
  form.querySelectorAll = (selector) => (selector === 'button[type="submit"]' ? buttons : []);
  return { form, box, send, options: buttons.slice(0, -1) };
}

const aFile = (name, size = 2048) => ({ name, size, lastModified: 1 });
const asItem = (file, folder = false) => ({ kind: 'file', getAsFile: () => file, webkitGetAsEntry: () => ({ isDirectory: folder, name: file.name }) });
const drop = (form, ...items) => form.fire('drop', { preventDefault() {}, dataTransfer: { types: ['Files'], items } });
const chipsOf = (form) => form.deckMedia.chips.map((chip) => ({ name: chip.name, state: chip.state, why: chip.why.textContent }));
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Send during an upload looks off and still takes the focus: a `disabled` button is skipped by Tab, which then lands on Remove (paste-files spec 8). */
const waits = (send) => ({ looksOff: send.attributes['aria-disabled'] === 'true', focusable: !send.disabled });
const WAITING = { looksOff: true, focusable: true };
const READY = { looksOff: false, focusable: true };

/** A deck that takes every upload, numbering the ids it hands back. */
const taking = () => {
  let next = 0;
  const calls = [];
  const fetch = (url, options) => {
    calls.push({ url, options });
    next += 1;
    return Promise.resolve({ status: 201, json: () => Promise.resolve({ id: `med_00000000000${next}` }) });
  };
  return { fetch, calls };
};

test('a dropped file uploads, its id joins the files field, and the box stops asking for words (E17)', async () => {
  const deck = taking();
  const { form, box, send } = aForm(deck.fetch);
  dropFiles(form);
  drop(form, asItem(aFile('shot.png')));

  assert.equal(uploading(form), true);
  assert.deepEqual(waits(send), WAITING);
  assert.equal(send.textContent, 'Uploading 1 of 1…');
  assert.equal(deck.calls[0].url, '/api/media?item=itm_0123456789ab&name=shot.png');
  await settled();
  assert.equal(uploading(form), false);
  assert.deepEqual(chipsOf(form), [{ name: 'shot.png', state: 'done', why: '' }]);
  assert.equal(form.deckMedia.field.value, 'med_000000000001');
  assert.equal(box.hasAttribute('required'), false);
  assert.deepEqual({ ...waits(send), label: send.textContent }, { ...READY, label: 'Send' });

  sentFiles(form, 'med_000000000001');
  assert.deepEqual(chipsOf(form), []);
  assert.equal(box.hasAttribute('required'), true, 'no file left, so words are asked for again');
});

test('a folder, a duplicate and a fifth file are refused in the client and never uploaded (E5, E18, E3)', async () => {
  const deck = taking();
  const { form } = aForm(deck.fetch);
  dropFiles(form);
  const shot = aFile('shot.png');
  drop(form, asItem(aFile('pictures', 0), true), asItem(shot), asItem(shot));
  drop(form, asItem(aFile('b.png')), asItem(aFile('c.png')), asItem(aFile('d.png')), asItem(aFile('e.png')));
  await settled();

  assert.deepEqual(chipsOf(form).filter((chip) => chip.state === 'refused'), [
    { name: 'pictures', state: 'refused', why: "Folders can't be attached; drop the files inside." },
    { name: 'shot.png', state: 'refused', why: 'shot.png is already attached.' },
  ]);
  assert.deepEqual(deck.calls.map((call) => new URL(call.url, 'http://deck').searchParams.get('name')), ['shot.png', 'b.png', 'c.png', 'd.png']);
  assert.equal(form.deckMedia.note.textContent, 'A reply takes at most 4 files.');
});

test("the deck's refusal is the chip's words (E15), and an upload that never arrived offers Retry (E7)", async () => {
  const { form } = aForm(() => Promise.resolve({ status: 409, json: () => Promise.resolve({ error: 'This thread is closed. Reopen it to attach.' }) }));
  dropFiles(form);
  drop(form, asItem(aFile('late.png')));
  await settled();
  assert.deepEqual(chipsOf(form), [{ name: 'late.png', state: 'refused', why: 'This thread is closed. Reopen it to attach.' }]);

  const lost = aForm(() => Promise.reject(new TypeError('Failed to fetch')));
  dropFiles(lost.form);
  drop(lost.form, asItem(aFile('cut.png')));
  await settled();
  const [chip] = lost.form.deckMedia.chips;
  assert.equal(chip.why.textContent, 'Upload of cut.png stopped.');
  assert.deepEqual(chip.actions.children.map((button) => button.textContent), ['Retry', 'Remove']);
  assert.equal(lost.form.deckMedia.field.value, '', 'a refused file is never sent');
});

test('Retry uploads the same file again, and its id joins the files field (E7)', async () => {
  const bodies = [];
  const { form } = aForm((url, options) => {
    bodies.push(options.body);
    return bodies.length === 1 ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ status: 201, json: () => Promise.resolve({ id: 'med_000000000001' }) });
  });
  dropFiles(form);
  const file = aFile('cut.png');
  drop(form, asItem(file));
  await settled();

  form.deckMedia.chips[0].actions.children.find((button) => button.textContent === 'Retry').fire('click');
  await settled();

  assert.deepEqual(bodies, [file, file]);
  assert.deepEqual(chipsOf(form), [{ name: 'cut.png', state: 'done', why: '' }]);
  assert.equal(form.deckMedia.field.value, 'med_000000000001');
});

test('Retry with four files held uploads nothing and says why, and works once one is removed', async () => {
  const names = [];
  const { form } = aForm((url) => {
    names.push(new URL(url, 'http://deck').searchParams.get('name'));
    const id = `med_${names.length}`;
    return id === 'med_1' ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ status: 201, json: () => Promise.resolve({ id }) });
  });
  dropFiles(form);
  drop(form, asItem(aFile('cut.png')));
  await settled();
  drop(form, ...['b.png', 'c.png', 'd.png', 'e.png'].map((name) => asItem(aFile(name))));
  await settled();
  const [cut, held] = form.deckMedia.chips;
  const press = (chip, label) => chip.actions.children.find((button) => button.textContent === label).fire('click');

  press(cut, 'Retry');
  await settled();
  assert.deepEqual(names, ['cut.png', 'b.png', 'c.png', 'd.png', 'e.png']);
  assert.equal(form.deckMedia.note.textContent, 'A reply takes at most 4 files.');
  assert.equal(cut.state, 'refused');

  press(held, 'Remove');
  press(cut, 'Retry');
  await settled();
  assert.deepEqual(names.slice(5), ['cut.png']);
  assert.equal(form.deckMedia.note.textContent, '');
  assert.equal(form.deckMedia.field.value, 'med_6,med_3,med_4,med_5');
});

test('a file removed on its way up is called off, and Send comes back', () => {
  let signal = null;
  const { form, send } = aForm((url, options) => {
    signal = options.signal;
    return new Promise(() => {});
  });
  dropFiles(form);
  drop(form, asItem(aFile('slow.png')));
  assert.deepEqual(waits(send), WAITING);

  const [chip] = form.deckMedia.chips;
  chip.actions.children.find((button) => button.textContent === 'Remove').fire('click');

  assert.equal(signal.aborted, true);
  assert.deepEqual({ ...waits(send), label: send.textContent, chips: form.deckMedia.chips.length }, { ...READY, label: 'Send', chips: 0 });
});

test('while a file uploads, Send in a thread and in the chat takes the focus, and a press sends nothing and keeps the file (paste-files spec 8)', () => {
  for (const [where, install, chat] of [['thread', (env) => installInPlace(env, () => {}, () => {}), false], ['chat', (env) => installReply(env, () => {}), true]]) {
    const { form, send } = aForm(() => new Promise(() => {}));
    if (chat) Object.assign(send, { name: 'choice' });
    form.getAttribute = (name) => ({ action: '/reply', 'data-in-place': chat ? null : '' })[name] ?? null;
    const listeners = {};
    const posts = [];
    install({ document: { addEventListener: (type, run) => { listeners[type] = run; } }, fetch: (url) => posts.push(url), URLSearchParams });
    dropFiles(form);
    drop(form, asItem(aFile('slow.png')));

    assert.deepEqual({ ...waits(send), label: send.textContent }, { ...WAITING, label: 'Uploading 1 of 1…' }, where);
    let prevented = false;
    listeners.submit({ target: form, submitter: send, preventDefault() { prevented = true; } });
    assert.deepEqual({ prevented, posts, chips: chipsOf(form).map((chip) => chip.name) }, { prevented: true, posts: [], chips: ['slow.png'] }, where);
  }
});

test("on a question, Send is the button that waits on an upload, and the options go off with it (E6)", async () => {
  let arrive = null;
  const { form, send, options } = aForm(() => new Promise((resolve) => {
    arrive = () => resolve({ status: 201, json: () => Promise.resolve({ id: 'med_000000000001' }) });
  }), [['Yes'], ['No'], ['Later', true]]);
  dropFiles(form);
  drop(form, asItem(aFile('shot.png')));

  const look = () => ({ reply: [waits(send).looksOff, send.textContent], options: options.map((button) => [button.textContent, button.disabled]) });
  assert.deepEqual(look(), { reply: [true, 'Uploading 1 of 1…'], options: [['Yes', true], ['No', true], ['Later', true]] });
  arrive();
  await settled();
  assert.deepEqual(look(), { reply: [false, 'Send'], options: [['Yes', false], ['No', false], ['Later', true]] }, 'an option off before the upload stays off');
});

test('a sent reply draws its image lazily, linked full size, and a name is text, never markup', () => {
  const html = renderFiles([{ id: 'med_0123456789ab', type: 'image/png', name: '<b>x</b>.png', bytes: 2048, url: '/media/itm_0123456789ab/med_0123456789ab.png' }]);
  assert.match(html, /<a class="file image" href="\/media\/itm_0123456789ab\/med_0123456789ab\.png" target="_blank"/);
  assert.match(html, /<img src="\/media\/itm_0123456789ab\/med_0123456789ab\.png" alt="&lt;b&gt;x&lt;\/b&gt;\.png" loading="lazy" \/>/);
  assert.equal(renderFiles([{ type: 'image/png', name: 'x', url: 'javascript:alert(1)' }]).includes('href'), false);
  assert.equal(renderFiles(undefined), '');
});
