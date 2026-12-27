/**
 * status-line-tabs S4 (spec 5; L8, A8): the store numbers a folder and nothing shows the number. Every page, every
 * region of the Rune window's view and `deck_status`'s answer are read whole off a deck with two numbered folders.
 *
 * Every test takes its own store directory and port: this machine runs a real deck on 4321.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { deckOnAPort } from '../testUtils.mjs';

const { listDeckNumbers, postItem, registerRun, resolveItem } = await import('../store.mjs');
const { callTool } = await import('../server.mjs');
const { REGIONS } = await import('../view/index.mjs');

const MINE = path.join('D:', 'work', 'pilot');
const THEIRS = path.join('D:', 'work', 'kettle');

/** A deck number as it was drawn: `D1`, alone or before a name. */
const NUMBER = /\bD\d/;

const runQuery = (repo) => `run=${encodeURIComponent(repo)}`;

test('no page or view region holds a deck number', async (t) => {
  const base = await deckOnAPort(t);
  for (const repo of [MINE, THEIRS]) registerRun({ repo, pid: process.pid });
  assert.deepEqual(Object.values(listDeckNumbers()), [1, 2], 'the store still numbers both (A8)');
  const mine = postItem({ kind: 'signoff', title: 'Merge it', body: 'the pilot body', repo: MINE });
  const theirs = postItem({ kind: 'question', title: 'Which valve?', body: 'the kettle body', repo: THEIRS });
  const settled = postItem({ kind: 'signoff', title: 'Built', body: 'the pilot report', repo: MINE });
  resolveItem(settled.id, 'read');

  const pages = ['/?run=', '/?run=&all=1', `/?${runQuery(MINE)}`, `/?${runQuery(THEIRS)}`, '/items',
    ...[mine, theirs, settled].map((item) => `/thread/${item.id}`)];
  for (const at of pages) {
    // Without the inlined stylesheet and the templates' comments, which cite old decisions as `D8`.
    const page = (await (await fetch(base + at)).text()).replace(/<style>[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, '');
    assert.match(page, /the (pilot|kettle) /, `${at} was drawn`);
    assert.doesNotMatch(page, NUMBER, at);
  }

  const views = ['screen=home&run=', `screen=home&${runQuery(MINE)}`, `screen=home&${runQuery(THEIRS)}&all=1`, 'screen=items',
    ...[mine, theirs].map((item) => `screen=thread&id=${item.id}`)];
  for (const query of views) {
    const { regions } = await (await fetch(`${base}/api/view?${query}`)).json();
    assert.deepEqual(Object.keys(regions).sort(), Object.keys(REGIONS).sort(), 'every region answered');
    for (const [name, region] of Object.entries(regions)) assert.doesNotMatch(JSON.stringify(region), NUMBER, `${name} at ${query}`);
  }
});

test('deck_status answers with the slices saved and no deck number', async (t) => {
  await deckOnAPort(t);
  for (const repo of [MINE, THEIRS]) {
    const run = registerRun({ repo, pid: process.pid });
    const { text } = callTool('deck_status', { slug: 'a-run', run: run.id, slices: [{ slice: 'S1 strip', state: 'planned' }] }).content[0];
    assert.match(text, /^1 slice saved; /);
    assert.doesNotMatch(text, NUMBER);
  }
});

test("every `code` an older Rune window reads is the tab's name", async (t) => {
  const base = await deckOnAPort(t);
  for (const repo of [MINE, THEIRS]) registerRun({ repo, pid: process.pid });
  const item = postItem({ kind: 'question', title: 'Which valve?', body: 'the kettle body', repo: THEIRS });
  const regionsAt = async (query) => (await (await fetch(`${base}/api/view?${query}`)).json()).regions;

  const home = await regionsAt('screen=home&run=');
  assert.deepEqual(
    home.tabs.tabs.map((tab) => [tab.code, tab.name]),
    [['Overview', 'Overview'], ['pilot', 'pilot'], ['kettle', 'kettle']],
  );
  assert.equal(home.queue.cards[0].tab.code, 'kettle');
  assert.equal((await regionsAt(`screen=thread&id=${item.id}`)).thread.nav.code, 'kettle');
  assert.equal((await regionsAt(`screen=home&${runQuery(MINE)}`)).strip.tab.code, 'pilot');
});
