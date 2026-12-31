/**
 * deck-media S5 (spec 3, 15; §2a E9 E10): a player keeps playing through a page update, and a file that will not load
 * says so in a quiet box. Through `keepMedia` and `watchPlayers` on a stand-in tree: the least element they touch. The
 * player's look and its playing through real updates in a real browser are the slice's live evidence.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { keepMedia, watchPlayers, watchViewer } from '../ui/js/media.mjs';
import { renderFiles } from '../ui/render-media.mjs';

/** The least element `media.mjs` touches: attributes, children, a few selectors, `closest`, and a move. */
class Node {
  constructor(tag, attributes = {}, children = []) {
    this.tag = tag;
    this.attributes = { ...attributes };
    this.children = [];
    this.parentNode = null;
    this.text = '';
    for (const child of children) this.append(child);
  }
  append(child) {
    if (typeof child === 'string') this.text += child;
    else {
      child.parentNode = this;
      this.children.push(child);
    }
    return this;
  }
  getAttribute(name) {
    return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null;
  }
  hasAttribute(name) {
    return Object.hasOwn(this.attributes, name);
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
  /** A comma list of descendant chains, each part a tag, a class and an attribute at most: `[data-media] a.image`. */
  matches(selector) {
    return selector.split(',').some((one) => {
      const parts = one.trim().split(/\s+/);
      const [, tag, named, attribute, value] = /^(\w*)(?:\.([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(parts.pop());
      if (tag && tag !== this.tag) return false;
      if (named && !(this.className ?? this.getAttribute('class') ?? '').split(' ').includes(named)) return false;
      if (attribute && (value === undefined ? !this.hasAttribute(attribute) : this.getAttribute(attribute) !== value)) return false;
      return parts.length === 0 || Boolean(this.parentNode?.closest(parts.join(' ')));
    });
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    this.append(child);
    return child;
  }
  removeChild(child) {
    this.children.splice(this.children.indexOf(child), 1);
    child.parentNode = null;
  }
  cloneNode() {
    const copy = new Node(this.tag, this.attributes, this.children.map((child) => child.cloneNode()));
    copy.text = this.text;
    return copy;
  }
  addEventListener() {}
  focus() {}
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  querySelectorAll(selector) {
    const found = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  closest(selector) {
    for (let node = this; node; node = node.parentNode) if (node.matches(selector)) return node;
    return null;
  }
  contains(node) {
    return node === this || this.children.some((child) => child.contains(node));
  }
  replaceChild(fresh, old) {
    if (fresh.parentNode) fresh.parentNode.children.splice(fresh.parentNode.children.indexOf(fresh), 1);
    this.children[this.children.indexOf(old)] = fresh;
    fresh.parentNode = this;
    old.parentNode = null;
  }
  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join('');
  }
  set textContent(words) {
    this.text = words;
  }
}

/** An audio player as `renderFiles` lays it out, its media element in the state a browser would report. */
const aPlayer = (id, media = {}) => new Node('figure', { 'data-media': id }, [Object.assign(new Node('audio', { src: `/media/itm_0123456789ab/${id}.mp3` }), { paused: true, currentTime: 0, readyState: 0 }, media)]);

/** A thread region: a reply's words and the players under it. */
const aRegion = (words, ...players) => new Node('div', { 'data-live': 'thread' }, [new Node('p', {}, [words]), ...players]);

test('a playing player survives a swap: the same node, still at 12 s, with the reply text around it updated', () => {
  const playing = aPlayer('med_0123456789ab', { paused: false, currentTime: 12, readyState: 4 });
  const old = aRegion('the first answer', playing);
  const next = aRegion('the first answer, and a second reply posted', aPlayer('med_0123456789ab'));

  keepMedia(old, next);

  const kept = next.querySelector('[data-media]');
  assert.equal(kept, playing, 'the node that was playing is the one in the new region');
  assert.equal(kept.querySelector('audio').currentTime, 12);
  assert.equal(next.children[0].textContent, 'the first answer, and a second reply posted');
  assert.equal(old.querySelectorAll('[data-media]').length, 0, 'it moved rather than copied');
});

test('a paused player started earlier is kept too, and one never played is taken fresh', () => {
  const paused = aPlayer('med_000000000001', { currentTime: 1200, readyState: 1 });
  const untouched = aPlayer('med_000000000002');
  const old = aRegion('x', paused, untouched);
  const freshUntouched = aPlayer('med_000000000002');
  const next = aRegion('y', aPlayer('med_000000000001'), freshUntouched);

  keepMedia(old, next);

  assert.deepEqual(next.querySelectorAll('[data-media]'), [paused, freshUntouched]);
});

test('a figure the keyboard is on is kept though nothing in it was played, so closing the viewer leaves focus there (deck-media S16)', () => {
  const link = new Node('a');
  const focused = new Node('figure', { 'data-media': 'med_000000000001' }, [link]);
  const old = aRegion('x', focused);
  old.ownerDocument = { activeElement: link };
  const next = aRegion('y', new Node('figure', { 'data-media': 'med_000000000001' }));

  keepMedia(old, next);

  assert.deepEqual(next.querySelectorAll('[data-media]'), [focused]);
});

test('a player whose twin the update does not carry stays out', () => {
  const playing = aPlayer('med_0123456789ab', { paused: false, currentTime: 3, readyState: 4 });
  const next = aRegion('the thread moved on');

  keepMedia(aRegion('x', playing), next);

  assert.equal(next.querySelectorAll('[data-media]').length, 0);
});

/** A document that hands its listeners back, so a test can fire an event the way a browser would. */
function aDocument() {
  const heard = [];
  return {
    heard,
    addEventListener: (type, listener, capture) => heard.push({ type, listener, capture: Boolean(capture) }),
    fire(type, target, more = {}) {
      for (const one of heard) if (one.type === type) one.listener({ type, target, ...more });
    },
  };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

test('a removed file shows the removed box: its load fails and the deck answers 404', async () => {
  const html = renderFiles([{ id: 'med_0123456789ab', type: 'audio/mpeg', name: 'call.mp3', bytes: 3 * 1024 * 1024, url: '/media/itm_0123456789ab/med_0123456789ab.mp3' }]);
  assert.match(html, /<p class="media-removed">call\.mp3 \(3 MB\) was removed when its ticket closed\.<\/p>/);
  const asked = [];
  const document = aDocument();
  watchPlayers(document, (url, options) => {
    asked.push([url, options.method]);
    return Promise.resolve({ status: 404 });
  });
  const player = aPlayer('med_0123456789ab');

  assert.ok(document.heard.some((one) => one.type === 'error' && one.capture), 'a load error does not bubble, so it is caught on the way down');
  document.fire('error', player.querySelector('audio'));
  await settled();

  assert.deepEqual(asked, [['/media/itm_0123456789ab/med_0123456789ab.mp3', 'HEAD']]);
  assert.equal(player.getAttribute('data-state'), 'removed');
});

test('a file still there that will not play shows the could-not-be-shown box, and so does a deck that is gone', async () => {
  const html = renderFiles([{ id: 'med_0123456789ab', type: 'video/mp4', name: 'run.mp4', bytes: 2048, url: '/media/itm_0123456789ab/med_0123456789ab.mp4' }]);
  assert.match(html, /<p class="media-broken">run\.mp4 could not be shown\. <a href="\/media\/itm_0123456789ab\/med_0123456789ab\.mp4" target="_blank" rel="noopener">Open in browser<\/a><\/p>/);
  const answers = [Promise.resolve({ status: 200 }), Promise.reject(new TypeError('fetch failed'))];
  const document = aDocument();
  watchPlayers(document, () => answers.shift());
  const there = aPlayer('med_000000000001');
  const gone = aPlayer('med_000000000002');

  document.fire('error', there.querySelector('audio'));
  document.fire('error', gone.querySelector('audio'));
  await settled();

  assert.equal(there.getAttribute('data-state'), 'broken');
  assert.equal(gone.getAttribute('data-state'), 'broken');
});

test('a video that ends without one picture says so, though its load never failed: Firefox fires no error for it', async () => {
  const document = aDocument();
  watchPlayers(document, () => Promise.resolve({ status: 200 }));
  const ended = (videoWidth, totalVideoFrames) => {
    const video = Object.assign(new Node('video', { src: '/media/itm_0123456789ab/med_0123456789ab.mp4' }), { videoWidth, getVideoPlaybackQuality: () => ({ totalVideoFrames }) });
    const figure = new Node('figure', { 'data-media': 'med_0123456789ab' }, [video]);
    document.fire('ended', video);
    return figure;
  };
  const noPicture = ended(1280, 0);
  const played = ended(1280, 168);
  const soundOnly = ended(0, 0);
  const audio = aPlayer('med_000000000001');
  document.fire('ended', audio.querySelector('audio'));
  await settled();

  assert.deepEqual([noPicture, played, soundOnly, audio].map((figure) => figure.getAttribute('data-state')), ['broken', null, null, null]);
  assert.ok(document.heard.some((one) => one.type === 'ended' && one.capture), 'ended does not bubble either');
});

test('a focused player steps 5 s on the arrows and a minute on PageUp and PageDown, never past either end (E11)', () => {
  const document = aDocument();
  watchPlayers(document, () => Promise.resolve({ status: 200 }));
  const audio = aPlayer('med_0123456789ab', { currentTime: 1200, duration: 2400 }).querySelector('audio');
  const press = (key) => {
    let prevented = false;
    document.fire('keydown', audio, { key, preventDefault: () => (prevented = true) });
    return prevented;
  };

  assert.equal(press('PageUp'), true, 'the step is ours, not the browser scrolling the page');
  assert.equal(audio.currentTime, 1260);
  press('ArrowLeft');
  press('PageDown');
  assert.equal(audio.currentTime, 1195);
  press('ArrowRight');
  assert.equal(audio.currentTime, 1200);
  audio.currentTime = 2390;
  press('PageUp');
  assert.equal(audio.currentTime, 2400);
  audio.currentTime = 3;
  press('ArrowLeft');
  assert.equal(audio.currentTime, 0);
  assert.equal(press('Enter'), false);
  document.fire('keydown', audio, { key: 'ArrowLeft', altKey: true, preventDefault: () => assert.fail('Alt+Left is Back, not a seek') });
  assert.equal(audio.currentTime, 0);
});

/** A page of one video under a thread, its viewer watched and the video in it; `close` is the viewer's own. */
function aWatchedVideo() {
  const video = new Node('video');
  const figure = new Node('figure', { class: 'media player video', 'data-media': 'med_0123456789ab' }, [video, new Node('span', { class: 'player-name' }, ['run.mp4']), new Node('button', { class: 'bigger' })]);
  const thread = new Node('main', {}, [figure]);
  const body = new Node('body', {}, [thread]);
  const document = Object.assign(aDocument(), { body, createElement: (tag) => new Node(tag), querySelectorAll: (selector) => body.querySelectorAll(selector) });
  const { close } = watchViewer(document);
  document.fire('click', figure.querySelector('.bigger'), { preventDefault() {} });
  return { close, figure, thread, dialog: body.querySelector('dialog') };
}

test('a playing video moves into the viewer and back, the node itself, a copy holding its place (spec 16)', () => {
  const { close, figure, thread, dialog } = aWatchedVideo();
  assert.equal(dialog.open, true);
  assert.equal(dialog.contains(figure), true, 'the playing node is in front');
  assert.equal(thread.querySelectorAll('[data-media]').length, 1, 'a copy holds its place');

  close();

  assert.equal(dialog.open, false);
  assert.deepEqual(thread.children, [figure], 'the node is home, its copy gone');
});

test('a video whose thread has left the page goes with the viewer', () => {
  const { close, figure, thread, dialog } = aWatchedVideo();
  thread.parentNode.removeChild(thread);

  close();

  assert.equal(dialog.open, false);
  assert.equal(figure.parentNode, null);
});

test('a player offers no speed: no chips beside it, and the browser menu has no speed entry (spec 3 as narrowed)', () => {
  const html = renderFiles([
    { id: 'med_0123456789ab', type: 'audio/mpeg', name: 'a.mp3', bytes: 10, url: '/media/itm_0123456789ab/med_0123456789ab.mp3' },
    { id: 'med_0123456789ac', type: 'video/mp4', name: 'v.mp4', bytes: 10, url: '/media/itm_0123456789ab/med_0123456789ac.mp4' },
  ]);
  assert.match(html, /<audio controls controlslist="noplaybackrate" preload="none" src="\/media\/itm_0123456789ab\/med_0123456789ab\.mp3"/);
  assert.match(html, /<video controls controlslist="noplaybackrate" preload="none" src="\/media\/itm_0123456789ab\/med_0123456789ac\.mp4"/);
  assert.doesNotMatch(html, /data-rate|Playback speed/);
});

test('each figure draws its controls: a download on all three under the file name, a bigger view on a video alone (spec 16, 18)', () => {
  const draw = (type, name, ext) => renderFiles([{ id: 'med_0123456789ab', type, name, bytes: 10, url: `/media/itm_0123456789ab/med_0123456789ab.${ext}` }]);
  const picture = draw('image/png', 'shot.png', 'png');
  const audio = draw('audio/mpeg', 'call.mp3', 'mp3');
  const video = draw('video/mp4', '"><i>a & b</i>.mp4', 'mp4');
  const downloads = (html) => html.match(/<a class="download"[^>]*>/g);

  assert.deepEqual(downloads(picture), ['<a class="download" href="/media/itm_0123456789ab/med_0123456789ab.png" download="shot.png" aria-label="Download shot.png" title="Download shot.png">']);
  assert.deepEqual(downloads(audio), ['<a class="download" href="/media/itm_0123456789ab/med_0123456789ab.mp3" download="call.mp3" aria-label="Download call.mp3" title="Download call.mp3">']);
  const safe = '&quot;&gt;&lt;i&gt;a &amp; b&lt;/i&gt;.mp4';
  assert.deepEqual(downloads(video), [`<a class="download" href="/media/itm_0123456789ab/med_0123456789ab.mp4" download="${safe}" aria-label="Download ${safe}" title="Download ${safe}">`]);
  assert.equal(video.includes('<i>'), false, 'a name is text, never markup');
  assert.deepEqual([picture, audio, video].map((html) => html.split('<button type="button" class="bigger"').length - 1), [0, 0, 1]);
});
