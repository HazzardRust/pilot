/**
 * S1 of fewest-user-steps (spec 5; L4, L5, A2): the user ticks a human step in the browser. The tick is stored on
 * the thread's step as `done: <ISO time>`, behind the trusted-origin check, only on an open steps thread; no agent
 * writes one; the page and the home card say `<n> of <m> owed`.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';

import { KIND_QUESTION, KIND_STEPS, KIND_TICKET } from '../items.mjs';
import { storeText } from '../store-text.mjs';
import { DeckRefusal, closeItem, listItems, postItem, postSteps, registerRun, storeDir, tickStep } from '../store.mjs';
import { deckOnAPort, postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';
import { renderHomePage } from '../ui/render.mjs';
import { renderHumanSteps } from '../ui/render-cards.mjs';

const REPO = path.resolve('D:/work/pilot');
const reread = (id) => listItems().find((item) => item.id === id);
const stored = () => storeText(storeDir());
const refused = (...words) => (error) => error instanceof DeckRefusal && words.every((word) => error.message.includes(word));
const THREE = [{ text: 'Merge the main PR #140 on GitHub.' }, { text: 'Set STRIPE_KEY in Vercel.' }, { text: 'Open the app.' }];

const aGreen = (title = 'Ship the widget') => postStored({ kind: KIND_TICKET, title, body: shapedTicketBody(title), repo: REPO, sliceCount: 3, state: 'green' });
const aStepsThread = (steps = THREE) => postSteps({ ticket: aGreen().id, repo: REPO, title: 'Human steps', steps });

/** A form post as the browser makes it, over `node:http` so the headers are the test's own. */
const press = (base, fields, headers = {}) =>
  new Promise((resolve, reject) => {
    const request = http.request(`${base}/step`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers } });
    request.on('response', (response) => {
      response.resume();
      response.on('end', () => resolve({ status: response.statusCode, location: response.headers.location ?? null }));
    });
    request.on('error', reject);
    request.end(String(new URLSearchParams(fields)));
  });

test('a tick is stored and survives a reload', (t) => {
  tempDeck(t);
  const steps = aStepsThread();

  const ticked = tickStep(steps.id, 2, true);
  assert.equal(ticked.id, steps.id);
  const after = reread(steps.id).steps;
  assert.equal(typeof after[1].done, 'string', 'step 2 holds its tick');
  assert.ok(!Number.isNaN(Date.parse(after[1].done)), 'as an ISO time');
  assert.equal(after[0].done, undefined, 'step 1 is still owed');
  assert.equal(after[2].done, undefined, 'step 3 is still owed');
  assert.equal(after[1].text, 'Set STRIPE_KEY in Vercel.', 'the text is untouched');

  const first = after[1].done;
  const again = stored();
  tickStep(steps.id, 2, true);
  assert.equal(reread(steps.id).steps[1].done, first, 'a second tick keeps the first tick\'s time');
  assert.equal(stored(), again, 'and writes nothing');

  tickStep(steps.id, 2, false);
  assert.deepEqual(reread(steps.id).steps[1], { text: 'Set STRIPE_KEY in Vercel.' }, 'an untick removes the field');
});

test('the route ticks behind the trusted origin', async (t) => {
  const base = await deckOnAPort(t);
  const steps = aStepsThread();
  const before = stored();

  const foreign = await press(base, { id: steps.id, n: '1', done: '1' }, { origin: 'http://evil.example' });
  assert.equal(foreign.status, 403);
  assert.equal(stored(), before, 'a foreign origin writes nothing');

  const own = await press(base, { id: steps.id, n: '1', done: '1' }, { origin: base });
  assert.equal(own.status, 303);
  assert.equal(own.location, `/thread/${steps.id}`);
  assert.equal(typeof reread(steps.id).steps[0].done, 'string', 'the store is ticked');

  const back = await press(base, { id: steps.id, n: '1', done: '0', back: '/?run=x' }, { origin: base });
  assert.equal(back.status, 303);
  assert.equal(back.location, '/?run=x', 'back where it was pressed');
  assert.equal(reread(steps.id).steps[0].done, undefined, 'and unticked');

  const offsite = await press(base, { id: steps.id, n: '1', done: '1', back: '//evil.example' }, { origin: base });
  assert.equal(offsite.location, `/thread/${steps.id}`, 'a back that is not a path on this deck goes to the thread');

  const unsure = stored();
  const neither = await press(base, { id: steps.id, n: '1', done: 'yes' }, { origin: base });
  assert.equal(neither.status, 400, 'done is "1" or "0"');
  const outside = await press(base, { id: steps.id, n: '4', done: '1' }, { origin: base });
  assert.equal(outside.status, 400, 'a step the thread does not have is refused');
  assert.equal(stored(), unsure);
});

test('a tick touches only an open steps thread', (t) => {
  tempDeck(t);
  const open = aStepsThread();
  const closed = aStepsThread();
  closeItem(closed.id);
  const question = postItem({ kind: KIND_QUESTION, title: 'Which port?', body: '4321?', repo: REPO });
  const before = stored();

  assert.throws(() => tickStep(closed.id, 1, true), refused(closed.id, 'closed'));
  assert.throws(() => tickStep('itm_000000000000', 1, true), refused('itm_000000000000'));
  assert.throws(() => tickStep(question.id, 1, true), refused(question.id, 'steps'));
  for (const n of [0, 4, 1.5, Number.NaN]) {
    assert.throws(() => tickStep(open.id, n, true), refused('1 to 3'), `n ${n}`);
  }
  assert.equal(stored(), before, 'nothing refused is written');
});

test('no agent writes a tick', (t) => {
  tempDeck(t);
  const steps = aStepsThread([{ text: 'One.', done: '2026-12-14T00:00:00.000Z' }, { text: 'Two.', done: true }]);
  assert.deepEqual(reread(steps.id).steps, [{ text: 'One.' }, { text: 'Two.' }], 'postSteps copies each text alone');
  assert.throws(() => postItem({ kind: KIND_STEPS, title: 'Steps', body: 'Do it.', repo: REPO, ticket: aGreen().id }), refused('kind must be one of', '"steps"'));
});

test('the page says what is owed', (t) => {
  tempDeck(t);
  const steps = aStepsThread();
  tickStep(steps.id, 1, true);

  const open = renderHumanSteps(reread(steps.id));
  assert.match(open, /2 of 3 owed/);
  assert.equal((open.match(/<form [^>]*action="\/step"/g) ?? []).length, 3, 'a tick form per step while open');

  const runs = [{ ...registerRun({ repo: REPO, pid: process.pid }), feature: 'x' }];
  const home = renderHomePage(listItems(), runs, null, false, {}, {}, Date.now());
  const card = [...home.matchAll(/<article[^>]*>.*?<\/article>/gs)].map(([article]) => article).find((article) => article.includes(`/thread/${steps.id}"`));
  assert.match(card, /2 of 3 owed/, 'the home card counts what is owed');

  closeItem(steps.id);
  const shut = renderHumanSteps(reread(steps.id));
  assert.match(shut, /2 of 3 owed/);
  assert.doesNotMatch(shut, /<form/, 'a closed thread draws its ticks with no form');
  assert.equal((shut.match(/<li class="ticked"/g) ?? []).length, 1, 'its one tick drawn read-only');
});
