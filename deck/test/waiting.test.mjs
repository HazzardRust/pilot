/**
 * The one rule for a ticket that waits on the user (waiting-on-you spec 1, 3, 4, 5, 6): whose turn a thread is, the
 * chain of tickets it holds, the two numbers and the message about a stop. Pure, so the items are built by hand.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { heldBy, holdsUp, stopDue, waitOf, waitingCount } from '../waiting.mjs';
import { ticketQueueOf } from '../items.mjs';

const REPO = 'D:/work/alpha';
const at = (minute) => new Date(Date.UTC(2026, 11, 29, 10, minute)).toISOString();
const MINUTE = 60_000;

const ticket = (id, more = {}) => ({ kind: 'ticket', id, title: `title ${id}`, repo: REPO, state: 'yellow', postedAt: at(0), replies: [], ...more });
const thread = (id, on, kind = 'walkthrough', more = {}) => ({ kind, id, title: id, repo: REPO, ticket: on, postedAt: at(0), replies: [], ...more });
const said = (from, text, more = {}) => ({ from, text, repliedAt: at(5), ...more });
const VERDICT = ['Sign off', 'Not yet'];

test('each of the four kinds is a step of the user\'s, by its own word', () => {
  const kinds = [['walkthrough', 'walkthrough'], ['gate1', 'plan'], ['gate2', 'Sign off'], ['signoff', 'Sign off'], ['question', 'question']];
  for (const [kind, needs] of kinds) {
    const items = [ticket('itm_a'), thread('itm_t', 'itm_a', kind, { options: VERDICT })];
    assert.deepEqual(waitOf(items[0], items), { step: { id: 'itm_t', needs }, after: [], own: true }, kind);
  }
});

test('a thread that is not the user\'s turn is no step', () => {
  const none = {
    'human steps': thread('itm_t', 'itm_a', 'steps'),
    'a closed thread': thread('itm_t', 'itm_a', 'walkthrough', { resolvedAt: at(6), resolution: 'done' }),
    'the user spoke last': thread('itm_t', 'itm_a', 'walkthrough', { replies: [said('pilot', 'look'), said('user', 'I did')] }),
    'the user spoke last, before a deck note': thread('itm_t', 'itm_a', 'question', { blocking: true, replies: [said('user', 'yes'), said('deck', 'Stashed itm_a', { event: 'stashed' })] }),
    'a promise': thread('itm_t', 'itm_a', 'walkthrough', { replies: [said('pilot', 'I will be back', { promise: true })] }),
    'a question its timer closes': thread('itm_t', 'itm_a', 'question', { options: ['Yes', 'No'], recommended: 'Yes' }),
    'a gate signed, its landing running': thread('itm_t', 'itm_a', 'gate2', { options: VERDICT, replies: [said('user', 'Sign off'), said('pilot', 'landing now')] }),
  };
  for (const [why, item] of Object.entries(none)) {
    const items = [ticket('itm_a'), item];
    assert.deepEqual(waitOf(items[0], items), { step: null, after: [], own: false }, why);
  }
});

test('a deck note leaves an unanswered question the user\'s, and an agent\'s answer makes it theirs again', () => {
  const stashed = thread('itm_t', 'itm_a', 'question', { blocking: true, replies: [said('deck', 'Stashed itm_a', { event: 'stashed' })] });
  const answered = thread('itm_t', 'itm_a', 'gate2', { options: VERDICT, replies: [said('user', 'Not yet'), said('qa', 'fixed, look again')] });
  for (const item of [stashed, answered]) {
    const items = [ticket('itm_a'), item];
    assert.equal(waitOf(items[0], items).step?.id, 'itm_t');
  }
});

test('of three threads the oldest is the step', () => {
  const items = [ticket('itm_a'), thread('itm_2', 'itm_a', 'question', { postedAt: at(2) }), thread('itm_1', 'itm_a', 'gate1', { postedAt: at(1) }), thread('itm_3', 'itm_a', 'walkthrough', { postedAt: at(3) })];
  assert.equal(waitOf(items[0], items).step.id, 'itm_1');
});

test('a chain of three shares the last one\'s step, and each names the ticket it starts after', () => {
  const items = [ticket('itm_a', { startsAfter: ['itm_b'] }), ticket('itm_b', { startsAfter: ['itm_c'] }), ticket('itm_c'), thread('itm_t', 'itm_c')];
  const step = { id: 'itm_t', needs: 'walkthrough' };
  assert.deepEqual(waitOf(items[0], items), { step, after: [{ id: 'itm_b', title: 'title itm_b' }], own: false });
  assert.deepEqual(waitOf(items[1], items), { step, after: [{ id: 'itm_c', title: 'title itm_c' }], own: false });
  assert.deepEqual(waitOf(items[2], items), { step, after: [], own: true });
  assert.equal(holdsUp(items[3], items), 2);
});

test('a circle a merge closed ends, each naming the other', () => {
  const items = [ticket('itm_a', { startsAfter: ['itm_b'] }), ticket('itm_b', { startsAfter: ['itm_a'] })];
  assert.deepEqual(waitOf(items[0], items), { step: null, after: [{ id: 'itm_b', title: 'title itm_b' }], own: false });
  assert.deepEqual(waitOf(items[1], items), { step: null, after: [{ id: 'itm_a', title: 'title itm_a' }], own: false });
});

test('a merged ticket is read as its host, and a lost one holds nothing', () => {
  const merged = ticket('itm_m', { state: 'closed', resolvedAt: at(1), mergedInto: 'itm_h' });
  const items = [ticket('itm_a', { startsAfter: ['itm_m', 'itm_gone'] }), merged, ticket('itm_h', { state: 'red' }), thread('itm_p', 'itm_h', 'gate1')];
  assert.deepEqual(heldBy(items[0], items), ['itm_h']);
  assert.equal(waitOf(items[0], items).step.id, 'itm_p');
});

test('landing frees the next ticket with its human steps still open, and so does closing without landing', () => {
  const landed = thread('itm_g', 'itm_b', 'gate2', { landing: { state: 'landed' }, resolvedAt: at(3), resolution: 'signed' });
  const freed = [ticket('itm_a', { startsAfter: ['itm_b'] }), ticket('itm_b', { state: 'green' }), landed, thread('itm_s', 'itm_b', 'steps')];
  assert.deepEqual(heldBy(freed[0], freed), []);
  const closed = [ticket('itm_a', { startsAfter: ['itm_b'] }), ticket('itm_b', { state: 'closed', resolvedAt: at(3) })];
  assert.deepEqual(heldBy(closed[0], closed), []);
  const building = [ticket('itm_a', { startsAfter: ['itm_b'] }), ticket('itm_b', { state: 'green' })];
  assert.deepEqual(heldBy(building[0], building), ['itm_b']);
});

test('a question still open on a merged ticket is its host\'s step, counted once and holding up what waits on the host', () => {
  const items = [
    ticket('itm_h', { state: 'red' }), ticket('itm_m', { state: 'closed', resolvedAt: at(3), mergedInto: 'itm_h' }),
    thread('itm_q', 'itm_m', 'question'), ticket('itm_c', { startsAfter: ['itm_h'] }),
  ];
  assert.deepEqual(waitOf(items[0], items), { step: { id: 'itm_q', needs: 'question' }, after: [], own: true });
  assert.equal(waitingCount(items, REPO), 1);
  assert.equal(holdsUp(items[2], items), 1);
});

test('the number waiting drops on one answer while the total stays, and counts no ticket held through another', () => {
  const items = [
    ticket('itm_a', { state: 'red' }), thread('itm_p', 'itm_a', 'gate1'),
    ticket('itm_b'), thread('itm_w', 'itm_b'),
    ticket('itm_c', { startsAfter: ['itm_b'] }),
    ticket('itm_d', { state: 'green' }), thread('itm_g', 'itm_d', 'gate2', { landing: { state: 'landed' }, resolvedAt: at(3) }), thread('itm_s', 'itm_d', 'steps'),
  ];
  const total = (list) => ['red', 'yellow', 'green'].flatMap((state) => ticketQueueOf(list, REPO, state)).length;
  assert.deepEqual([total(items), waitingCount(items, REPO)], [4, 2]);
  const answered = items.map((item) => (item.id === 'itm_w' ? { ...item, replies: [said('user', 'done')] } : item));
  assert.deepEqual([total(answered), waitingCount(answered, REPO)], [4, 1]);
  assert.equal(waitingCount(items, 'D:/work/beta'), 0);
});

const granted = { artefact: 'x', gate1: 'itm_none', grantedAt: at(0) };
/** Two queued tickets: one with a long walkthrough, one with a short one that also holds a third. */
const stopped = () => [
  ticket('itm_a', { plan: granted }), thread('itm_long', 'itm_a', 'walkthrough', { screens: ['1', '2', '3'], postedAt: at(1) }),
  ticket('itm_b', { plan: granted }), thread('itm_short', 'itm_b', 'walkthrough', { screens: ['1'], postedAt: at(7) }),
  ticket('itm_c', { startsAfter: ['itm_b'] }),
];
const RELEASED = { ticket: 'itm_z', live: false, at: at(4) };

test('a stop is due 20 minutes after the last ticket began to wait, for the step with the fewest listed steps', () => {
  assert.deepEqual(stopDue(stopped(), REPO, { coPilot: RELEASED }), {
    at: Date.parse(at(7)) + 20 * MINUTE, step: { id: 'itm_short', needs: 'walkthrough' }, tickets: ['itm_a', 'itm_b', 'itm_c'],
  });
  assert.equal(stopDue(stopped(), REPO, { coPilot: { ...RELEASED, at: at(30) } }).at, Date.parse(at(50)), 'never before the co-pilot let go');
});

test('of two steps as short, the one that frees the most tickets is named, though it is the younger', () => {
  const items = stopped().map((item) => (item.id === 'itm_long' ? { ...item, screens: ['1'] } : item));
  assert.equal(stopDue(items, REPO, { coPilot: RELEASED }).step.id, 'itm_short');
});

test('no message while the deck is paused, a co-pilot builds, or a ticket waits on an agent', () => {
  assert.equal(stopDue(stopped(), REPO, { coPilot: RELEASED, paused: true }), null);
  assert.equal(stopDue(stopped(), REPO, { coPilot: { ticket: 'itm_a', live: true, at: at(4) } }), null);
  assert.equal(stopDue([], REPO, {}), null, 'nothing queued');
  const onAgent = [...stopped(), ticket('itm_d', { startsAfter: ['itm_e'] }), ticket('itm_e', { state: 'red' })];
  assert.equal(stopDue(onAgent, REPO, { coPilot: RELEASED }), null, 'held by a ticket the architect has');
  assert.equal(stopDue([...stopped(), ticket('itm_d'), thread('itm_q', 'itm_d', 'question')], REPO, { coPilot: RELEASED }), null, 'one the lane can start');
  assert.equal(stopDue(stopped(), REPO, { coPilot: { ...RELEASED, ticket: 'itm_a' } }), null, 'one owed a successor co-pilot');
});

test('one message per stop, closed or not, and another after a later grant and stop', () => {
  const message = { kind: 'question', id: 'itm_n', title: 'Building has stopped until you answer', repo: REPO, postedAt: at(27), replies: [] };
  for (const more of [{}, { resolvedAt: at(28), resolution: 'Closed by the user' }]) {
    assert.equal(stopDue([...stopped(), { ...message, ...more }], REPO, { coPilot: RELEASED }), null);
  }
  const later = stopDue([...stopped(), message], REPO, { coPilot: { ...RELEASED, at: at(40) } });
  assert.equal(later.at, Date.parse(at(60)));
});
