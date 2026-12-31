/**
 * S1 of steps-thread-explorer: a user replies on an open steps thread, the reply is stored as the
 * explorer's, the pilot's wait is not handed it, and only the fallback brings it to the pilot
 * (spec 1, 5, 6; L1-L3, L8).
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE2, KIND_STEPS, KIND_TICKET, NOT_YET, OWNER_PICK_UP_MS, PASS_KINDS, SIGN_OFF, ownerOf } from '../items.mjs';
import { DeckRefusal, addReply, fallbackDue, listItems, ownerFilter, postSteps, repliesSince, resolveItem } from '../store.mjs';
import { claimForExplorer } from '../store-steps.mjs';
import { renderThreadPage } from '../ui/render-pages.mjs';
import { replyView } from '../view/reply.mjs';
import { postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const REPO = path.join('D:', 'work', 'pilot');
const STEPS = [{ text: 'Merge the main PR #140 on GitHub.' }, { text: 'Set STRIPE_KEY in Vercel.' }];
const reread = (id) => listItems().find((item) => item.id === id);

/** A landed green ticket and its open steps thread, posted the way the lander posts one. */
const anOpenSteps = () => {
  const ticket = postStored({ kind: KIND_TICKET, title: 'land it', body: shapedTicketBody('land it'), repo: REPO, state: 'green' });
  const at = new Date().toISOString();
  postStored({
    kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo: REPO, ticket: ticket.id, options: [SIGN_OFF, NOT_YET],
    replies: [{ from: 'user', text: SIGN_OFF, repliedAt: at }], resolution: 'landed abc1234', resolvedAt: at,
    landing: { state: 'landed', sha: 'abc1234def' },
  });
  return postSteps({ ticket: ticket.id, repo: REPO, title: 'Human steps', steps: STEPS });
};

test('a steps thread takes a user reply', (t) => {
  tempDeck(t);
  const steps = anOpenSteps();
  addReply(steps.id, 'Where is the Vercel env page?');
  const after = reread(steps.id);
  assert.deepEqual(after.replies.map((reply) => [reply.from, reply.text]), [['user', 'Where is the Vercel env page?']]);
  assert.equal(after.owner, 'explorer');
  assert.equal(ownerOf(after), 'explorer');
});

test('a pilot-owned steps thread stays the pilot\'s', (t) => {
  tempDeck(t);
  const { id, ticket } = anOpenSteps();
  // A thread a pass or the fallback gave the pilot, as the store holds it: after a user reply; postStored writes `owner: 'pilot'`.
  const replies = [{ from: 'user', text: 'Which project?', repliedAt: new Date().toISOString(), seq: 1, deliveredAt: new Date().toISOString(), deliveredTo: 'pilot' }];
  const passed = postStored({ kind: KIND_STEPS, title: 'Human steps', body: 'Do these by hand, then press Done.', steps: STEPS, ticket, repo: REPO, replies });
  assert.notEqual(passed.id, id);
  addReply(passed.id, 'Can you check step 1?');
  assert.equal(reread(passed.id).owner, 'pilot');
  const question = { id: 'itm_0123456789ab', kind: 'question', replies: [] };
  claimForExplorer(question);
  assert.equal(Object.hasOwn(question, 'owner'), false, 'any other kind untouched');
});

test('a steps thread posted before the explorer, stored the pilot\'s with no reply, is the explorer\'s on its first', (t) => {
  tempDeck(t);
  const { ticket } = anOpenSteps();
  // As postSteps stored every steps thread until this feature: `owner: 'pilot'` (postStored's default), no reply yet.
  const old = postStored({ kind: KIND_STEPS, title: 'Human steps', body: 'Do these by hand, then press Done.', steps: STEPS, ticket, repo: REPO });
  assert.equal(reread(old.id).owner, 'pilot');
  addReply(old.id, 'Where is the Vercel env page?');
  assert.equal(reread(old.id).owner, 'explorer');
});

test('the pilot\'s wait is not handed it', (t) => {
  tempDeck(t);
  const steps = anOpenSteps();
  addReply(steps.id, 'Which Vercel project?');
  const reply = repliesSince(0).replies.find((each) => each.itemId === steps.id);
  assert.equal(reply.text, 'Which Vercel project?');
  assert.equal(ownerFilter('pilot')(reply), false);
  assert.equal(ownerFilter('explorer')(reply), true);
  assert.equal(PASS_KINDS.includes('explorer'), false, 'nobody passes a thread to the explorer (L2)');
});

test('the page offers a box beside Done', (t) => {
  tempDeck(t);
  const steps = anOpenSteps();
  const items = listItems();
  const { prompt, ...box } = replyView({ items }, { id: steps.id });
  assert.deepEqual(box, { mode: 'reply', id: steps.id, options: [], dismiss: false });
  const html = renderThreadPage(reread(steps.id), items);
  assert.equal(html.match(/action="\/reply"/g)?.length, 1, 'one reply form');
  assert.equal(html.match(/action="\/close"/g)?.length, 1, 'one close form: Done');
  assert.ok(html.indexOf('action="/reply"') < html.indexOf('action="/close"'), 'the box above Done');
  assert.equal(/form="close-/.test(html), false, 'no Close beside Send');
  const placeholder = html.match(/<textarea[^>]*placeholder="([^"]*)"/)?.[1] ?? '';
  assert.equal(prompt.placeholder, placeholder, 'the view sends the page\'s own words');
  assert.match(placeholder, /step/i, 'the box asks about a step');
  assert.doesNotMatch(placeholder, /pilot/i, 'the explorer answers it, not the pilot');
});

test('unhanded, it reaches the pilot in 30 s', (t) => {
  tempDeck(t);
  const steps = anOpenSteps();
  const { seq, repliedAt } = addReply(steps.id, 'Is step 2 done for me?').replies.at(-1);
  const at = Date.parse(repliedAt);
  const unheard = () => 0; // the explorer never picked it up and has no wait parked
  assert.deepEqual(fallbackDue(REPO, at + OWNER_PICK_UP_MS - 1, unheard).overdue, []);
  assert.deepEqual(fallbackDue(REPO, at + OWNER_PICK_UP_MS, unheard).overdue.map((reply) => reply.seq), [seq]);
});

test('nobody resolves it', (t) => {
  tempDeck(t);
  const steps = anOpenSteps();
  addReply(steps.id, 'Done already?');
  for (const author of ['pilot', 'pilot:pilot-explorer', 'pilot:pilot-qa']) {
    assert.throws(() => resolveItem(steps.id, 'done', author), (error) => error instanceof DeckRefusal && error.message.includes('Done'), author);
  }
  assert.equal(reread(steps.id).resolvedAt, undefined, 'the thread stays open');
});
