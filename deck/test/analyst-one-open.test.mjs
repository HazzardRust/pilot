/**
 * debugging-workflow S4, spec 11 and 12; L5, L10, A4.
 *
 * One problem analysis at a time on the deck: the analyst's state thread is a
 * `report` it posts (A4), and `postItem` refuses a second while one is open,
 * whichever repository either is in (L10), naming the open one. Nobody else is
 * limited. The analyst owns what it posts (L5), so a user's reply on its threads
 * is heard by its own wait and not the pilot's.
 *
 * Every test takes its own store directory; never port 4321, since this machine
 * runs a real deck. Tool calls go over `node:http` with no agent, as in
 * `auditor-owner.test.mjs`.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { deckOnAPort, tempDeck } from '../testUtils.mjs';

const { addReply, listItems, postItem, registerRun, resolveItem } = await import('../store.mjs');
const { authorKind, ownerOf, waiterKind } = await import('../items.mjs');
const { callTool } = await import('../server.mjs');
const { renderThreadPage } = await import('../ui/render.mjs');

const ALPHA = 'D:/work/alpha';
const BETA = 'D:/work/beta';
const ANALYST = 'pilot:pilot-problem-analyst';

const stored = (id) => listItems().find((item) => item.id === id);
const analysis = (title, repo = ALPHA) =>
  postItem({ kind: 'report', title, body: 'Logbook: D:/x/logbook.md', repo, author: ANALYST });

const callApi = (base, name, args = {}) =>
  new Promise((resolve, reject) => {
    const request = http.request(`${base}/api/tool`, { method: 'POST', agent: false, headers: { 'content-type': 'application/json' } }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve(body));
    });
    request.on('error', reject);
    request.end(JSON.stringify({ name, arguments: args }));
  });
const payloadOf = (body) => JSON.parse(JSON.parse(body).content[0].text);
const saidIn = (payload) => payload.replies.map((reply) => reply.text);

test('a second analysis is refused while one is open, in any repository, naming the open one', (t) => {
  tempDeck(t);
  const first = analysis('Analysis: login loops');

  assert.throws(
    () => analysis('Analysis: slow export'),
    new RegExp(`a problem analysis is already running: ${first.id} \\(Analysis: login loops\\); one at a time`),
  );
  assert.throws(() => analysis('Analysis: beta crash', BETA), new RegExp(first.id), 'one per deck, not per repository (L10)');
  assert.throws(
    () => callTool('deck_post', { kind: 'report', title: 'Analysis: via the tool', body: 'x', repo: ALPHA, author: ANALYST }),
    new RegExp(first.id),
    'the deck_post tool goes through the same refusal',
  );
  assert.equal(listItems().filter((item) => item.author === 'problem-analyst').length, 1, 'nothing second was stored');
});

test('once the open analysis is resolved, a new one posts', (t) => {
  tempDeck(t);
  const first = analysis('Analysis: login loops');
  resolveItem(first.id, 'Proposal posted', ANALYST);

  const second = analysis('Analysis: slow export', BETA);
  assert.equal(stored(second.id).author, 'problem-analyst');
});

test('an analysis its analyst left open is the pilot to take and close, which frees the deck (L11)', (t) => {
  tempDeck(t);
  const stale = analysis('Analysis: login loops');
  assert.throws(() => resolveItem(stale.id, 'abandoned: the analyst ended', undefined), /owned by problem-analyst/);

  callTool('deck_reply', { id: stale.id, text: 'Taking this: the analyst ended with it open.', author: '', to: 'pilot' });
  resolveItem(stale.id, 'abandoned: the analyst ended', undefined);
  assert.ok(stored(analysis('Analysis: slow export').id), 'a new analysis posts');
});

test('other authors are not limited while an analysis is open', (t) => {
  tempDeck(t);
  analysis('Analysis: login loops');

  for (const author of [undefined, 'pilot:pilot-qa']) {
    const report = postItem({ kind: 'report', title: `A report by ${author ?? 'the pilot'}`, body: 'done', repo: ALPHA, author });
    assert.ok(stored(report.id), `${author ?? 'the pilot'} posts a report`);
  }
  const question = postItem({ kind: 'question', title: 'Which fix?', body: 'A or B', repo: ALPHA, author: ANALYST });
  assert.ok(stored(question.id), 'the analyst itself still posts a question beside its state thread');
});

test('the analyst owns its question and walkthrough, and waits as itself', (t) => {
  tempDeck(t);
  const question = postItem({ kind: 'question', title: 'Is it every login?', body: 'Yes or no', repo: ALPHA, author: ANALYST });
  const walk = postItem({ kind: 'walkthrough', title: 'Reproduce it', body: 'Open /login twice.', repo: ALPHA, author: ANALYST });

  assert.equal(ownerOf(stored(question.id)), 'problem-analyst');
  assert.equal(ownerOf(stored(walk.id)), 'problem-analyst');
  assert.equal(waiterKind(ANALYST), 'problem-analyst', 'a deck_wait stamped by the analyst waits as it, not as nobody');
});

test("a user's reply on the analyst's question reaches its wait and not the pilot's", async (t) => {
  const base = await deckOnAPort(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const question = postItem({ kind: 'question', title: 'Is it every login?', body: 'Yes or no', repo: ALPHA, author: ANALYST });
  addReply(question.id, 'Only after a timeout');

  const pilot = payloadOf(await callApi(base, 'deck_wait', { since: 0, timeout: 50, repo: ALPHA, author: '' }));
  assert.deepEqual(saidIn(pilot), [], "the pilot's wait is handed nothing of the analyst's");
  const analyst = payloadOf(await callApi(base, 'deck_wait', { since: 0, timeout: 50, repo: ALPHA, author: ANALYST }));
  assert.deepEqual(saidIn(analyst), ['Only after a timeout']);
});

test('its byline reads problem-analyst', (t) => {
  tempDeck(t);
  assert.equal(authorKind(ANALYST), 'problem-analyst');
  assert.equal(authorKind('pilot-problem-analyst'), 'problem-analyst');
  const report = analysis('Analysis: login loops');
  assert.match(renderThreadPage(stored(report.id)), /<span class="who by-problem-analyst">problem-analyst<\/span>/);
});
