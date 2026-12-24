/**
 * deck-in-memory S7, spec 8: one lookup table per frozen items array, and every finder that reads it answers
 * what its scan answers. The scan is still there for an array that is not frozen, so each finder is asked
 * both ways and held to one written answer. Nothing here opens a store or a port.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { tempDeck } from '../testUtils.mjs';

const { indexOf } = await import('../item-index.mjs');
const {
  SIGN_OFF, NOT_YET, gate2Blockers, inHandOf, isBehind, isLanding, liveTicketOf, nextTicketOf, openQuestionsOf, standingOf,
  switchOf, ticketQueueOf, ticketWornBy, unansweredBlockers,
} = await import('../items.mjs');
const { isReportOwed, owedThreadsOf } = await import('../owed.mjs');
const { addReply, postItem } = await import('../store.mjs');
const { deckSnapshot } = await import('../store-snapshot.mjs');
const { plainTitled, threadView } = await import('../view/thread.mjs');
const { ticketsView } = await import('../view/tickets.mjs');

const REPO = path.resolve('D:/work/index');
const AT = '2026-12-20T10:00:00.000Z';
const id = (n) => `itm_${String(n).padStart(12, '0')}`;
const item = (n, kind, more = {}) => ({ id: id(n), kind, title: `${kind} ${n}`, body: '', repo: REPO, postedAt: AT, replies: [], ...more });
const pressed = { from: 'user', text: SIGN_OFF, repliedAt: AT, seq: 1 };

/** A red live ticket, one landing, one landed, one merged into the red, a queue behind them, and two items sharing an id. */
const fixture = () => [
  null, // a hole a damaged store may hold: every scan reads past it
  item(1, 'ticket', { state: 'red', live: true }),
  item(2, 'ticket', { state: 'green', live: true }),
  item(3, 'gate2', { ticket: id(2), options: [SIGN_OFF, NOT_YET], replies: [pressed] }),
  item(4, 'ticket', { state: 'green' }),
  item(5, 'gate2', { ticket: id(4), options: [SIGN_OFF, NOT_YET], replies: [pressed], resolvedAt: AT, landing: { state: 'landed' } }),
  item(5, 'gate2', { ticket: id(4), title: 'the second of one id', options: [SIGN_OFF, NOT_YET], resolvedAt: AT }),
  item(6, 'ticket', { mergedInto: id(1), resolvedAt: AT }),
  item(7, 'question', { ticket: id(6), blocking: true }),
  item(8, 'ticket', { state: 'red' }),
  item(9, 'ticket', { state: 'red' }),
  item(10, 'question', { ticket: id(9), blocking: true }),
  item(11, 'question', { ticket: id(9), blocking: true, replies: [{ ...pressed, text: 'yes' }] }),
  item(12, 'question', { ticket: id(9), resolvedAt: AT }),
  item(13, 'question', {}),
  item(14, 'note', { ticket: id(8) }),
  item(14, 'ticket', { state: 'yellow', title: 'a ticket behind a note of its id' }),
  item(15, 'question', { ticket: id(14) }),
  item(8, 'ticket', { state: 'green', title: 'the second ticket of one id' }),
];

const ids = (list) => list.map((each) => each.id);
const at = (items, n) => items.find((each) => each?.id === id(n));

// [finder, what it answers on the fixture, any items put after it], each worked out by hand from the list above.
const ANSWERS = [
  ['liveTicketOf red', (items) => liveTicketOf(items, REPO, 'red')?.id, id(1)],
  ['liveTicketOf green, whose only live ticket is landing', (items) => liveTicketOf(items, REPO, 'green'), undefined],
  ['liveTicketOf any', (items) => liveTicketOf(items, REPO)?.id, id(1)],
  ['isLanding by a press', (items) => isLanding(at(items, 2), items), true],
  ['isLanding by the newest gate2 only', (items) => isLanding(at(items, 4), items), false],
  ['ticketQueueOf red', (items) => ids(ticketQueueOf(items, REPO, 'red')), [id(1), id(8), id(9)]],
  ['ticketQueueOf green', (items) => ids(ticketQueueOf(items, REPO, 'green')), [id(2), id(4), id(8)]],
  ['nextTicketOf red, the one an open question names', (items) => nextTicketOf(items, REPO, 'red')?.id, id(9)],
  ['nextTicketOf green, the head', (items) => nextTicketOf(items, REPO, 'green')?.id, id(4)],
  ['inHandOf green', (items) => inHandOf(items, REPO, 'green')?.id, id(4)],
  ['switchOf to a queued ticket', (items) => switchOf(items, REPO, { planning: { at: AT, from: id(1), to: id(9) } }, 'planning')?.to, id(9)],
  ['switchOf to a second ticket of one id', (items) => switchOf(items, REPO, { concluding: { at: AT, from: null, to: id(8) } }, 'concluding')?.to, id(8)],
  ['switchOf to a closed ticket', (items) => switchOf(items, REPO, { planning: { at: AT, from: null, to: id(6) } }, 'planning'), undefined],
  ['isBehind the ticket in hand', (items) => isBehind(at(items, 14), items), true],
  ['isBehind on a closed ticket', (items) => isBehind(at(items, 7), items), false],
  ['isBehind on a yellow ticket whose id a note has first', (items) => isBehind(at(items, 15), items), false],
  ['ticketWornBy through a merge', (items) => ticketWornBy(at(items, 7), items)?.id, id(1)],
  ['ticketWornBy past a note of the same id', (items) => ticketWornBy(at(items, 15), items)?.title, 'a ticket behind a note of its id'],
  ['ticketWornBy an id the deck does not hold', (items) => ticketWornBy({ kind: 'question', ticket: id(99) }, items), undefined],
  ['standingOf', (items) => [1, 2, 4, 6, 9].map((n) => standingOf(at(items, n), items)), ['in hand', 'landing', 'in hand', 'closed', 'parked']],
  ['openQuestionsOf', (items) => ids(openQuestionsOf(items, id(9))), [id(10), id(11)]],
  ['openQuestionsOf no ticket', (items) => ids(openQuestionsOf(items, undefined)), [id(13)]],
  ['gate2Blockers', (items) => gate2Blockers(items, id(9)), [id(10), id(11)]],
  ['unansweredBlockers', (items) => unansweredBlockers(items, id(9)), [id(10)]],
  ['isReportOwed', (items) => [2, 4].map((n) => isReportOwed(at(items, n), items)), [false, true]],
  ['owedThreadsOf', (items) => owedThreadsOf(items, REPO).map((owed) => `${owed.id} ${owed.why}`), [`${id(1)} architect owed`, `${id(4)} report owed`]],
  ['plainTitled, the first of one id', (items) => plainTitled(`see ${id(5)}, ${id(99)}`, items), `see gate2 5, ${id(99)}`],
  ['standingOf a landing ticket with open steps', (items) => standingOf(at(items, 2), items), 'waiting on your steps', [item(20, 'steps', { ticket: id(2) })]],
  ['isReportOwed once a report names it', (items) => isReportOwed(at(items, 4), items), false, [item(21, 'report', { ticket: id(4) })]],
  ['owedThreadsOf with a gate1 open on the red ticket', (items) => owedThreadsOf(items, REPO).map((owed) => `${owed.id} ${owed.why}`), [`${id(4)} report owed`], [item(22, 'gate1', { ticket: id(1) })]],
];

// The two screens read their items with no hole in them, as the store hands them over.
const readsOf = (items) => ({ seq: 1, items, runs: [], numbers: {}, agents: {}, added: [], alerts: {}, lanes: { coPilots: {}, switches: {} }, held: [] });
const SCREENS = [
  ["ticketsView's threads of a ticket", (items) => ids(ticketsView(readsOf(items), { run: REPO }).groups[0].rows.find((row) => row.id === id(9)).threads), [id(10), id(11)]],
  ['threadView, the first of one id', (items) => threadView(readsOf(items), { id: id(5) }).title, 'gate2 5'],
  ['threadView of an id the deck does not hold', (items) => threadView(readsOf(items), { id: id(99) }), null],
];

/** One finder asked of the items unfrozen, which it scans, then frozen, which it looks up. */
const bothWays = (t, [name, ask, expected], items) => t.test(name, () => {
  assert.deepEqual(ask(items), expected, 'the scan');
  Object.freeze(items);
  assert.ok(indexOf(items), 'the frozen array has a table');
  assert.deepEqual(ask(items), expected, 'the table');
});

test('the table answers what the scan answers', async (t) => {
  for (const row of ANSWERS) await bothWays(t, row, [...fixture(), ...(row[3] ?? [])]);
  for (const row of SCREENS) await bothWays(t, row, fixture().slice(1));
});

test('the table keeps the first of one id and every list in deck order', () => {
  const items = Object.freeze(fixture());
  const { byId, byTicket, tickets, live } = indexOf(items);
  assert.equal(byId.get(id(5)).title, 'gate2 5');
  assert.deepEqual(byTicket.get(id(4)), [items[5], items[6]]);
  assert.deepEqual(ids(tickets), [1, 2, 4, 6, 8, 9, 14, 8].map(id));
  assert.deepEqual(ids(live), [id(1), id(2)]);
});

test('one table per deck version', (t) => {
  tempDeck(t);
  const { id: question } = postItem({ kind: 'question', title: 'Which port?', body: 'Pick one.', repo: REPO, options: ['a', 'b'] });
  const { items } = deckSnapshot();
  const table = indexOf(items);
  assert.equal(indexOf(deckSnapshot().items), table, 'the same array has the same table');
  assert.equal(table.byId.get(question).replies.length, 0);

  addReply(question, 'a');
  const after = indexOf(deckSnapshot().items);
  assert.notEqual(after, table, 'a save has a new one');
  assert.equal(after.byId.get(question).replies.length, 1);
});

test('an array that is not frozen has no table', () => {
  assert.equal(indexOf(fixture()), null);
  assert.equal(indexOf([]), null);
  assert.equal(indexOf(Object.freeze([])).byId.size, 0);
});
