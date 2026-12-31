/** system-reminders S1: who makes a reminder, when it comes due, and that the pilot is told once. */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { EVENT } from '../../hooks/lib/deck-events.js';
import { setPause } from '../deck-pause.mjs';
import { KIND_GATE2, KIND_REMINDER, KIND_REPORT, KIND_TICKET, NOT_YET, SIGN_OFF } from '../items.mjs';
import { followUpGaps, remindersView, tickReminders } from '../reminders.mjs';
import { closeStore } from '../store-rows.mjs';
import { DeckRefusal, closeItem, listItems, postItem, reopenItem, repliesSince, storeDir } from '../store.mjs';
import { shapedTicketBody, takeLive, postStored, tempDeck } from '../testUtils.mjs';

const REPO = path.resolve('D:/work/alpha');
const OTHER = path.resolve('D:/work/beta');
const DAY = 24 * 60 * 60 * 1000;
const IN_3_DAYS = 'Follow-up: in 3 days: check that landings still finish, because the lander changed';
const AFTER_5 = 'Follow-up: after 5 tickets: count the refused sign-offs, because the check is new';

const reread = (id) => listItems().find((item) => item.id === id);
const reminders = (repo = REPO) => listItems().filter((item) => item.kind === KIND_REMINDER && item.repo === repo);
const report = (ticket, repo = REPO) => postItem({ kind: KIND_REPORT, title: 'Closing report', body: 'What landed.', repo, ticket });

/** Adds a closed gate2 to `ticket`, as a landing leaves one. */
const gate2On = (ticket, body, over = {}, repo = REPO) => {
  const at = new Date().toISOString();
  return postStored({
    kind: KIND_GATE2, title: 'Gate 2', body, repo, ticket, options: [SIGN_OFF, NOT_YET],
    replies: [{ from: 'user', text: SIGN_OFF, repliedAt: at }], resolution: 'landed abc1234', resolvedAt: at,
    landing: { state: 'landed', sha: 'abc1234def' }, ...over,
  });
};
const landed = (title, { body = 'Walked.', repo = REPO, over } = {}) => {
  const ticket = postStored({ kind: KIND_TICKET, title, body: shapedTicketBody(title), repo, state: 'green' });
  gate2On(ticket.id, body, over, repo);
  return ticket.id;
};
/** A ticket through its closing report: its id. */
const finish = (title, options = {}) => {
  const id = landed(title, options);
  report(id, options.repo);
  return id;
};
const finishMany = (n, options) => Array.from({ length: n }, (_, index) => finish(`ticket ${index + 1}`, options));
const linesOf = (id) => reread(id).replies.filter((reply) => reply.event === EVENT.reminderDue).map((reply) => reply.text);
const dueLines = () => listItems().filter((item) => item.kind === KIND_REMINDER).flatMap((item) => linesOf(item.id));
const round = (repo) => reminders(repo).findLast((item) => item.round);
const followUp = (repo) => reminders(repo).findLast((item) => !item.round);

test('a bad follow-up is refused', (t) => {
  for (const good of ['Walked.', '', IN_3_DAYS, `Walked.\n\n${AFTER_5}\n`, 'Follow-up: in 1 day: look, because it is new', 'Follow-up: in 30 days: x, because y', 'Follow-up: after 20 tickets: x, because y', `a\r\n${IN_3_DAYS}\r\nb`]) {
    assert.deepEqual(followUpGaps(good), [], good);
  }
  for (const bad of ['in 0 days: x, because y', 'in 31 days: x, because y', 'after 0 tickets: x, because y', 'after 21 tickets: x, because y', 'on Friday: x, because y', 'in 3 days: x', 'in 3 days: , because y', 'in 1.5 days: x, because y']) {
    const [gap, ...more] = followUpGaps(`Follow-up: ${bad}`);
    assert.match(gap ?? '', /Follow-up: in <1-30> days: <what>, because <why>.*after <1-20> tickets/, bad);
    assert.equal(more.length, 0);
  }
  assert.equal(followUpGaps(`- **Follow-up:** ${IN_3_DAYS.slice(11)}`).length, 1, 'a dressed-up line is refused, not lost');
  assert.match(followUpGaps(`${IN_3_DAYS}\n${AFTER_5}`)[0], /at most one follow-up, not 2/);

  tempDeck(t);
  const ticket = takeLive(postStored({ kind: KIND_TICKET, title: 'a', body: shapedTicketBody('a'), repo: REPO, state: 'green' }).id).id;
  const post = (body) => postItem({ kind: KIND_GATE2, title: 'Gate 2', body, repo: REPO, pr: '#250', sha: '0305827', ticket });
  assert.throws(() => post('Follow-up: in 31 days: x, because y'), (error) => error instanceof DeckRefusal && /in <1-30> days/.test(error.message));
  assert.equal(post(IN_3_DAYS).kind, KIND_GATE2);
});

test('only a finished ticket sets one', (t) => {
  tempDeck(t);
  const id = landed('signed and landed', { body: IN_3_DAYS });
  assert.equal(followUp(), undefined, 'nothing before the report');
  const { postedAt } = report(id);
  const made = followUp();
  assert.deepEqual([made.title, made.when, made.finished, made.postedAt], ['check that landings still finish', { days: 3 }, [], postedAt]);
  assert.ok(made.body.includes('Why: the lander changed') && made.body.includes(id));
  finish('unsigned', { body: AFTER_5, over: { replies: [{ from: 'user', text: NOT_YET, repliedAt: postedAt }] } });
  finish('unlanded', { body: AFTER_5, over: { landing: { state: 'refused' }, resolution: 'landing refused' } });
  finish('no line');
  assert.equal(reminders().filter((item) => !item.round).length, 1);
});

test('each kind comes due once', (t) => {
  tempDeck(t);
  finish('dated', { body: IN_3_DAYS });
  const { id, postedAt } = followUp();
  const from = Date.parse(postedAt);
  tickReminders({ now: from + 3 * DAY - 1 });
  assert.deepEqual(dueLines(), []);
  let told = 0;
  const announce = () => (told += 1);
  tickReminders({ now: from + 3 * DAY, announce });
  assert.deepEqual(linesOf(id), ['Reminder due: check that landings still finish']);
  closeStore(storeDir()); // the deck stops: the next pass is a fresh start's
  tickReminders({ now: from + 4 * DAY, announce });
  assert.deepEqual([linesOf(id).length, told], [1, 1]);
  closeItem(id);

  finish('counted', { body: AFTER_5, repo: OTHER });
  const counted = followUp(OTHER).id;
  closeItem(round(OTHER).id); // its sixth ticket is the follow-up's fifth, and one is due at a time
  finishMany(4, { repo: OTHER });
  tickReminders();
  assert.deepEqual(linesOf(counted), [], 'its own ticket does not count');
  finish('the fifth', { repo: OTHER });
  tickReminders();
  tickReminders();
  assert.equal(linesOf(counted).length, 1);
});

test('the sixth ticket brings one notice', (t) => {
  tempDeck(t);
  const first = finishMany(5);
  tickReminders();
  assert.deepEqual(dueLines(), []);
  reopenItem(first[0]);
  report(first[0]);
  assert.equal(round().finished.length, 5, 'a ticket finished twice counts once');
  const six = [...first, finish('ticket 6')];
  tickReminders();
  const told = round().id;
  assert.equal(linesOf(told).length, 1);
  for (const id of six) assert.ok(linesOf(told)[0].includes(id) && reread(told).body.includes(id));

  finish('ticket 7\ncheck: itm_x', { body: IN_3_DAYS });
  for (const { body } of [round(), followUp()]) assert.ok(body.includes('ticket 7 check: itm_x'), 'a title breaks no line');
  assert.deepEqual([reread(told).finished.length, round().finished.length], [6, 1], 'a new count beside the open notice');
  closeItem(told);
  finishMany(5);
  tickReminders();
  assert.equal(dueLines().length, 2, 'the twelfth brings the second');
  closeItem(round().id);

  finishMany(3);
  closeItem(round().id);
  finish('after the cancel');
  assert.equal(round().finished.length, 1);
});

test('a reopened ticket makes no second follow-up from the same sign-off, and one from a new one', (t) => {
  tempDeck(t);
  const id = finish('twice', { body: IN_3_DAYS });
  reopenItem(id);
  report(id);
  assert.equal(reminders().filter((item) => !item.round).length, 1);
  reopenItem(id);
  gate2On(id, AFTER_5, { postedAt: new Date(Date.now() + 1000).toISOString() });
  report(id);
  assert.deepEqual(followUp().when, { tickets: 5 });
});

test('one check at a time', (t) => {
  tempDeck(t);
  const later = Date.now() + 5 * DAY;
  finish('one', { body: IN_3_DAYS });
  finish('two', { body: IN_3_DAYS });
  finish('elsewhere', { body: IN_3_DAYS, repo: OTHER });
  setPause(true, 'user');
  tickReminders({ now: later });
  assert.deepEqual(dueLines(), [], 'a paused deck gives none');
  setPause(false, 'user');
  tickReminders({ now: later });
  tickReminders({ now: later });
  const [first, second] = reminders().filter((item) => !item.round).map((item) => item.id);
  assert.deepEqual([linesOf(first).length, linesOf(second).length, linesOf(followUp(OTHER).id).length], [1, 0, 1]);
  assert.deepEqual(remindersView(listItems(), REPO).filter((row) => row.when === 'due now').map((row) => row.id), [first]);
  closeItem(first);
  tickReminders({ now: later });
  assert.equal(linesOf(second).length, 1);
});

test('a cancelled one stays silent', (t) => {
  tempDeck(t);
  finish('one', { body: IN_3_DAYS });
  const { id, postedAt } = followUp();
  const { seq } = repliesSince(0);
  closeItem(id);
  assert.deepEqual(repliesSince(seq).replies, [], 'cancelling one that waits wakes nobody');
  const later = Date.parse(postedAt) + 5 * DAY;
  tickReminders({ now: later });
  assert.deepEqual(dueLines(), []);
  reopenItem(id);
  assert.equal(reread(id).postedAt, postedAt, 'reopened, it waits with its first date');
  tickReminders({ now: later });
  assert.equal(linesOf(id).length, 1);
  assert.throws(() => postItem({ kind: KIND_REMINDER, title: 'x', body: 'y', repo: REPO }), /kind must be one of/);
});

test('only a scratch deck moves its clock', (t) => {
  tempDeck(t);
  t.after(() => delete process.env.PILOT_REMINDER_DAYS_AHEAD);
  process.env.PILOT_REMINDER_DAYS_AHEAD = '4';
  finish('one', { body: IN_3_DAYS });
  tickReminders();
  assert.deepEqual(dueLines(), []);
  tickReminders({ scratch: true });
  assert.equal(dueLines().length, 1);
});
