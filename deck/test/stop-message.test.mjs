/**
 * The deck's message about a stop (waiting-on-you spec 6, A10), through the store: posted once by the timer it arms, and
 * closed by the deck once a co-pilot is granted.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { armStops } from '../stop-message.mjs';
import { archiveOld, closeItem, listItems, resolveItem, setCoPilot } from '../store.mjs';
import { renderMarkdown } from '../ui/markdown.mjs';
import { postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const REPO = 'D:/work/alpha';
const OLD = new Date(Date.now() - 60 * 60_000).toISOString();

/** Runs what is due now, as the daemon's timers would. */
const armNow = () => {
  const armed = [];
  armStops((_, due, fire) => { for (const [id, { key, at }] of due) if (at <= Date.now()) { armed.push(id); fire(id, key); } });
  return armed;
};
const messages = () => listItems().filter((item) => item.title === 'Building has stopped until you answer');
const queued = (title, more = {}) => postStored({ kind: 'ticket', title, body: shapedTicketBody(title), repo: REPO, state: 'yellow', postedAt: OLD, ...more });

test('one message names the quickest step, stays one when closed, and a grant closes the next', (t) => {
  tempDeck(t);
  const first = queued('Letters');
  const step = postStored({ kind: 'question', title: 'Which font?', body: 'Which?', repo: REPO, ticket: first.id, blocking: true, postedAt: OLD });
  const second = queued('Reports', { startsAfter: [first.id] });
  armNow();
  const [message] = messages();
  assert.ok(message.body.includes(step.id) && message.body.includes('Which font?'), message.body);
  assert.ok(message.body.includes(second.id), message.body);
  assert.ok(message.body.includes(`[Which font?](/thread/${step.id})`) && message.body.includes(`- [Reports](/thread/${second.id})`), message.body);
  assert.equal(message.ticket, undefined, 'it names no ticket, so it is never a step itself');
  armNow();
  assert.equal(messages().length, 1, 'armed again, still one');

  setCoPilot(first.id, true);
  armNow();
  assert.ok(messages()[0].resolvedAt, 'building started, so the deck closed it');

  setCoPilot(first.id, false);
  assert.deepEqual(armNow(), [], 'the next stop is not 20 minutes old');
});

test('a long queue of long titles still gets its message', (t) => {
  tempDeck(t);
  const long = 'A very long title '.repeat(12);
  const first = queued(long);
  postStored({ kind: 'question', title: long, body: 'Which?', repo: REPO, ticket: first.id, blocking: true, postedAt: OLD });
  for (let n = 0; n < 19; n += 1) queued(`${n} ${long}`, { startsAfter: [first.id] });
  armNow();
  assert.match(messages()[0].body, /All 20 tickets.*- and 15 more/s);
});

test('a title with brackets, a line break or a last backslash still opens its thread', (t) => {
  tempDeck(t);
  const first = queued('Letters [draft]\nin C:\\new\\');
  postStored({ kind: 'question', title: 'Which font?', body: 'Which?', repo: REPO, ticket: first.id, blocking: true, postedAt: OLD });
  armNow();
  assert.ok(renderMarkdown(messages()[0].body).includes(`<a href="/thread/${first.id}"`), messages()[0].body);
  assert.ok(messages()[0].body.includes(`- [Letters (draft) in C:/new/](/thread/${first.id})`), 'no backslash is left to escape the closing bracket in Rune');
});

test('a ticket closed while it is built ends its co-pilot, so a late release tells the same stop once', (t) => {
  tempDeck(t);
  const built = queued('Letters');
  const waits = queued('Reports');
  postStored({ kind: 'question', title: 'Which font?', body: 'Which?', repo: REPO, ticket: waits.id, blocking: true, postedAt: OLD });
  setCoPilot(built.id, true);
  resolveItem(built.id, 'Not needed');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 21 * 60_000 });
  armNow();
  assert.equal(messages().length, 1);
  t.mock.timers.tick(60_000);
  setCoPilot(built.id, false);
  armNow();
  assert.deepEqual(messages().map((message) => message.resolvedAt), [undefined], 'nothing is being built, so the message stays');
});

test('a message the user closes does not come back in the same stop', (t) => {
  tempDeck(t);
  const first = queued('Letters');
  postStored({ kind: 'question', title: 'Which font?', body: 'Which?', repo: REPO, ticket: first.id, blocking: true, postedAt: OLD });
  armNow();
  closeItem(messages()[0].id);
  armNow();
  assert.equal(messages().length, 1);
});

test('a closed message outlives the archive while its stop lasts, and leaves once a grant ends it', (t) => {
  tempDeck(t);
  const archive = () => archiveOld({ now: new Date(Date.now() + 2 * 24 * 60 * 60_000) });
  const first = queued('Letters');
  postStored({ kind: 'question', title: 'Which font?', body: 'Which?', repo: REPO, ticket: first.id, blocking: true, postedAt: OLD });
  armNow();
  const [{ id }] = messages();
  closeItem(id);
  archive();
  armNow();
  assert.deepEqual(messages().map((message) => message.id), [id], 'the same stop posts nothing new');

  setCoPilot(first.id, true);
  archive();
  assert.deepEqual(messages(), [], 'a message from an earlier stop is archived');
});
