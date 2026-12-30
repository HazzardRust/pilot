/**
 * A QA walkthrough's thread page draws its detail (URL, Login, Steps) before its body, so the
 * checked-for-you table the body carries sits under the steps (walkthrough-taste spec 3, L1).
 * A wizard's walkthrough (no author, or the pilot) and every other kind keep the body first.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE1, KIND_REPORT, KIND_WALKTHROUGH } from '../items.mjs';
import { addReply, postItem } from '../store.mjs';
import { renderThreadPage } from '../ui/render.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';

const REPO = path.join('D:', 'work', 'pilot');
const TABLE = '| Checked | Result |\n| --- | --- |\n| login | pass |\n| save | pass |';
const SCREENS = ['Open the board', 'Press New'];

const threadOf = (item) => renderThreadPage(item, [item], []);
const post = (kind, fields = {}) =>
  postItem({ kind, title: `A ${kind}`, body: TABLE, repo: REPO, ...fields });

test('a QA walkthrough opens with its overview, its steps in a closed fold', (t) => {
  tempDeck(t);
  const screens = Array.from({ length: 8 }, (_, i) => `Step ${i + 1}`);
  const page = threadOf(post(KIND_WALKTHROUGH, { screens, author: 'pilot:pilot-qa' }));
  const steps = page.indexOf('<ol class="steps">');
  const fold = page.indexOf('<details class="all-steps">');
  assert.ok(page.indexOf('<table') !== -1 && steps !== -1);
  assert.ok(page.indexOf('<table') < fold, 'the overview comes before the fold');
  assert.ok(fold !== -1 && fold < steps, 'the steps sit inside the fold');
  assert.ok(page.includes('<summary>All 8 steps</summary>'));
  assert.ok(!/<details class="all-steps"[^>]*\sopen/.test(page), 'the fold is closed');
});

test("a wizard walkthrough keeps its body before its steps (spec 9, L3)", (t) => {
  tempDeck(t);
  for (const author of [undefined, 'pilot:pilot']) {
    const page = threadOf(post(KIND_WALKTHROUGH, { screens: SCREENS, author }));
    assert.ok(page.indexOf('<table') < page.indexOf('<ol class="steps">'), String(author));
    assert.ok(!page.includes('<details class="all-steps"'), String(author));
  }
});

test('the web page draws the steps before the first message, once (deck-media spec 20)', (t) => {
  tempDeck(t);
  for (const author of ['pilot:pilot-qa', 'pilot:pilot']) {
    const posted = post(KIND_WALKTHROUGH, { screens: SCREENS, author });
    const page = threadOf(addReply(posted.id, 'A first message'));
    const message = page.indexOf('A first message');
    assert.ok(message !== -1 && page.indexOf('<ol class="steps">') < message, author);
    assert.equal(page.split('<ol class="steps">').length, 2, author);
  }
});

test('the login draws its code spans as a step does, and escapes the rest (standard-steps spec 1)', (t) => {
  tempDeck(t);
  const page = threadOf(post(KIND_WALKTHROUGH, { login: 'Paste `C:/x/deck-open.html` <b>now</b>' }));
  assert.ok(page.includes('Paste <code>C:/x/deck-open.html</code> &lt;b&gt;now&lt;/b&gt;'));
});

test('a walkthrough with no steps draws the table alone', (t) => {
  tempDeck(t);
  const page = threadOf(post(KIND_WALKTHROUGH));
  assert.ok(page.includes('<table'));
  assert.ok(!page.includes('<ol class="steps">'));
  assert.ok(!page.includes('<dt>Steps</dt>'));
});

test('a closing report and a gate keep the body first', (t) => {
  tempDeck(t);
  const report = threadOf(post(KIND_REPORT, { screens: SCREENS, author: 'pilot:pilot-qa' }));
  assert.ok(report.includes('<ol class="steps">'));
  assert.ok(!report.includes('<details class="all-steps"'));
  assert.ok(report.indexOf('<table') < report.indexOf('<ol class="steps">'));
  const gate = threadOf(postItem({
    kind: KIND_GATE1, title: 'A gate1', body: `${TABLE}\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices`, repo: REPO,
    ...withTicket({ artefact: 'a.md', sha: 'abc1234', locked: 1, slices: '| S | D |\n| --- | --- |\n| S1 | x |' }, REPO, 'red'),
  }));
  assert.ok(gate.indexOf('<table') < gate.indexOf('<dl class="detail">'));
});
