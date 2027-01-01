/**
 * walkthrough-pictures S2 (spec 7-10): the expanded view steps through the pictures and videos of the part of the page it
 * was opened from. Through `watchViewer` on the stand-in page; the playing itself is the slice's evidence in a real browser.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { watchPlayers, watchViewer } from '../ui/js/media.mjs';
import { Node, aDocument } from './media-dom.mjs';

const figure = (kind, name) => {
  const media = kind === 'image' ? new Node('a', { class: 'file image' }) : Object.assign(new Node(kind), { currentTime: 20, duration: 600, paused: true, pause() { this.paused = true; } });
  return new Node('figure', { class: `media ${kind === 'image' ? '' : 'player '}${kind}`, 'data-media': name }, [media, new Node('span', { class: 'player-name' }, [name]), ...(kind === 'video' ? [new Node('button', { class: 'bigger' })] : [])]);
};

/** A page of a thread and a chat, with its viewer watched. `shows` is the open item with an arrow at each side it has one. */
function aPage(thread, chat = []) {
  const region = new Node('div', { 'data-live': 'thread' }, thread);
  const body = new Node('body', {}, [region, new Node('div', { 'data-live': 'chat' }, chat)]);
  const document = Object.assign(aDocument(), { body, createElement: (tag) => new Node(tag), querySelectorAll: (selector) => body.querySelectorAll(selector) });
  watchPlayers(document, () => assert.fail('nothing failed to load'));
  const viewer = watchViewer(document);
  const part = (selector) => body.querySelector('dialog').querySelector(selector);
  return {
    ...viewer,
    region,
    part,
    isOpen: () => body.querySelector('dialog').open,
    open: (item) => document.fire('click', item.querySelector('.bigger, a.image'), { preventDefault() {} }),
    /** Whether the page took the key, pressed on what holds the focus. */
    press(key, target = body, more = {}) {
      let taken = false;
      document.fire('keydown', target, { key, preventDefault: () => (taken = true), ...more });
      return taken;
    },
    shows: () => `${part('.previous').hidden ? '' : '< '}${part('.player-name').textContent}${part('.next').hidden ? '' : ' >'}`,
  };
}

test('the arrows walk the pictures and videos of the thread in order, past audio, with none where there is nowhere to go', () => {
  const [first, sound, video, last] = [figure('image', 'one'), figure('audio', 'sound'), figure('video', 'two'), figure('image', 'three')];
  const page = aPage([first, sound, video, last], [figure('image', 'chat')]);

  page.open(first);
  const seen = [page.shows()];
  for (const side of ['.next', '.next', '.previous', '.previous']) {
    page.part(side).click();
    seen.push(page.shows());
  }

  assert.deepEqual(seen, ['one >', '< two >', '< three', '< two >', 'one >']);
  assert.deepEqual(page.region.children, [first, sound, video, last], 'the video is home, the node itself');
});

test('a single item has no arrow, and a file that is in the chat too is walked where it was opened', () => {
  const page = aPage([figure('image', 'same')], [figure('image', 'before'), figure('image', 'same')]);
  page.open(page.region.children[0]);
  assert.equal(page.shows(), 'same');
});

test('Left and Right step on a picture and on a focused video, Page Down still seeks, Escape closes', () => {
  const [first, video, last] = [figure('image', 'one'), figure('video', 'two'), figure('image', 'three')];
  const page = aPage([first, video, last]);
  const player = video.querySelector('video');
  assert.equal(page.press('ArrowRight'), false, 'no key is taken while the view is shut');

  page.open(first);
  assert.equal(page.press('ArrowRight'), true);
  player.paused = false;
  player.currentTime = 100;
  page.press('PageDown', player);
  assert.deepEqual([page.shows(), player.currentTime], ['< two >', 40]);
  assert.equal(page.press('ArrowLeft', player, { altKey: true }), false, 'Alt+Left is the browser\'s Back');

  page.press('ArrowRight', player);
  assert.deepEqual([page.shows(), player.paused, player.currentTime], ['< three', true, 40], 'paused where it was, not 5 s on');
  page.press('ArrowRight');
  assert.equal(page.shows(), '< three');

  assert.equal(page.press('Escape'), true);
  assert.equal(page.isOpen(), false);
  assert.equal(page.press('ArrowLeft'), false);
});

test('a page update keeps the open item and gives it the arrow a new message brings', () => {
  const page = aPage([figure('image', 'one')]);
  page.redrawn(); // before anything was opened
  page.open(page.region.children[0]);
  assert.equal(page.shows(), 'one');

  page.region.children = [];
  for (const name of ['one', 'new']) page.region.append(figure('image', name));
  page.redrawn();

  assert.equal(page.shows(), 'one >');
});
