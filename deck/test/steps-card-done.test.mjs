/**
 * S1 of steps-done-prune: an open steps card on the HTML home carries its own Done, one press on `/close`
 * that closes the thread and its ticket, landing back on the page it was pressed on (ADR 0233).
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE2, KIND_QUESTION, KIND_TICKET, NOT_YET, SIGN_OFF } from '../items.mjs';
import { closeItem, listItems, listStoredRuns, postItem, postSteps } from '../store.mjs';
import { deckOnAPort, postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';
import { renderCard, OVERVIEW_HREF } from '../ui/render-cards.mjs';
import { renderCardDone } from '../ui/render-cards.mjs';
import { renderHomePage } from '../ui/render.mjs';

const REPO = path.join('D:', 'work', 'pilot');
const reread = (id) => listItems().find((item) => item.id === id);
const DONE_FORM = /<form class="close" method="post" action="\/close" data-in-place>/g;
const count = (html) => (html.match(DONE_FORM) ?? []).length;

/** A landed green ticket with an open steps thread, as human-steps-reopen.test.mjs builds one. */
const aStepsThread = (title) => {
  const ticket = postStored({ kind: KIND_TICKET, title, body: shapedTicketBody(title), repo: REPO, state: 'green', live: true, concludedBy: 'itm_0123456789ab' });
  const at = new Date().toISOString();
  postStored({
    kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.\n\n| spec | result | evidence |\n| --- | --- | --- |\n| 1 | pass | ok |', repo: REPO, ticket: ticket.id,
    options: [SIGN_OFF, NOT_YET], replies: [{ from: 'user', text: SIGN_OFF, repliedAt: at }], resolution: 'landed abc1234', resolvedAt: at,
    landing: { state: 'landed', sha: 'abc1234def' },
  });
  return postSteps({ ticket: ticket.id, repo: REPO, title: 'Human steps', steps: [{ text: 'Merge the main PR #140 on GitHub.' }] });
};

const home = () => renderHomePage(listItems(), listStoredRuns(), REPO, true);

test('an open steps card carries one Done, and nothing else does', (t) => {
  tempDeck(t);
  const steps = aStepsThread('land it');
  const back = '/?run=';

  const form = renderCardDone(reread(steps.id), back);
  assert.equal(count(form), 1, 'one form posting /close');
  assert.ok(form.includes(`name="id" value="${steps.id}"`), 'with the thread id');
  assert.ok(form.includes(`name="back" value="${back}"`), "and the card's back");
  assert.match(form, /<button type="submit">Done<\/button>/);
  assert.ok(!form.includes('data-confirm'), 'no confirm');

  const question = postItem({ kind: KIND_QUESTION, title: 'Which port?', body: '4321?', repo: REPO });
  assert.equal(renderCardDone(reread(question.id), back), '', 'a question gets none');
  const user = postStored({ kind: 'user', title: 'mine', body: 'b', repo: REPO });
  assert.equal(renderCardDone(user, back), '', 'a user thread gets none');
  closeItem(steps.id);
  assert.equal(renderCardDone(reread(steps.id), back), '', 'a closed steps thread gets none');
  assert.ok(renderCard(reread(steps.id), { back }) !== '', 'the closed card still draws');
});

test('the home page draws a Done on each open steps card', (t) => {
  tempDeck(t);
  aStepsThread('first');
  aStepsThread('second');
  postItem({ kind: KIND_QUESTION, title: 'Which port?', body: '4321?', repo: REPO });

  assert.equal(count(home()), 2);
  assert.ok(OVERVIEW_HREF.length > 0);
});

test('one press of a card Done closes the thread and its ticket, back to the page', async (t) => {
  const base = await deckOnAPort(t);
  const steps = aStepsThread('land it');
  aStepsThread('other');
  const form = renderCardDone(reread(steps.id), '/?run=');
  const fields = new URLSearchParams();
  for (const [, name, value] of form.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g)) fields.set(name, value);

  const response = await fetch(`${base}/close`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: fields, redirect: 'manual',
  });

  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/?run=');
  assert.equal(reread(steps.id).resolution, 'Closed by you.');
  assert.equal(reread(steps.ticket).state, 'closed');
  assert.equal(count(home()), 1, 'the other steps card still waits');
});
