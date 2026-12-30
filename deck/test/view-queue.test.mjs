/**
 * rune-deck-ui S7: the queue region of the view is the page's queue, its labels are the server's, and its state
 * lines run in phase order (spec 2, 6b, 11). Every test takes its own store directory; never port 4321.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import {
  HANDOFF_FAILED, KIND_AUDIT, KIND_CREW_HANDOFF, KIND_GATE1, KIND_GATE2, KIND_HANDOFF, KIND_LESSON, KIND_QUESTION, KIND_SIGNOFF,
  KIND_STEPS, KIND_TICKET, KIND_USER, KIND_WALKTHROUGH, askFor, noteFor,
} from '../items.mjs';
import { SKIP_IT } from '../blocked-shape.mjs';
import { aTicket, postStored, takeLive, tempDeck } from '../testUtils.mjs';

const { postItem, registerRun, setCoPilot } = await import('../store.mjs');
const { renderHomePage, sameDeckAs, threadWalk } = await import('../ui/render-pages.mjs');
const { tabFor, tabsOf } = await import('../tabs.mjs');
const { cardOf, queueView } = await import('../view/queue.mjs');
const { readDeck } = await import('../view/reads.mjs');
const { default: tabsRegion } = await import('../view/tabs.mjs');

// The native spelling the store reads back (portable-store L2).
const ALPHA = path.resolve('D:/work/alpha');
const BETA = path.resolve('D:/work/beta');
const GAMMA = path.resolve('D:/work/gamma');

const ask = (title, repo, extra = {}) => postItem({ kind: 'question', title, body: 'A or B', repo, author: '', ...extra });

/** The home page as the browser gets it, for `run`'s scope. */
const pageHtml = (reads, run = null) =>
  renderHomePage(reads.items, reads.runs, run, false, reads.numbers, reads.agents, Date.now(), reads.added,
    null, null, reads.alerts, reads.lanes, reads.held);
/** The thread ids of the page's cards, in the order the page draws them. */
const pageIds = (reads, run = null) =>
  [...pageHtml(reads, run).matchAll(/<article\b[^>]*>.*?<h2><a href="\/thread\/([^"]+)">/gs)]
    .map(([, id]) => decodeURIComponent(id));

/** A live red ticket on `repo`, a red one queued behind it, and one thread of `kind` naming the queued one (ADR 0204); a crew handoff by default, since a question or walkthrough never folds (stuck-stash S4). */
function behindQueued(repo, kind = KIND_CREW_HANDOFF) {
  const queued = aTicket('Queued', 'red', repo);
  const inHand = takeLive(aTicket('In hand', 'red', repo).id);
  const thread = postStored({ kind, title: `${kind} on Queued`, body: 'Waiting.', repo, ticket: queued.id });
  return { inHand, queued, thread };
}

test('the queue is the page\'s queue, cards then fold', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  registerRun({ repo: BETA, pid: process.pid });
  ask('First', BETA);
  ask('Second', ALPHA);
  ask('Third', BETA);
  const { thread: folded } = behindQueued(ALPHA);
  const reads = readDeck();

  for (const run of [null, ALPHA, BETA]) {
    const ids = pageIds(reads, run);
    assert.ok(ids.length > 0, `the page draws cards for ${run}`);
    const view = queueView(reads, { run });
    assert.deepEqual([...view.cards, ...view.folded].map((card) => card.id), ids, `the scope ${run}`);
  }
  assert.deepEqual(queueView(reads, { run: ALPHA }).folded.map((card) => card.id), [folded.id], 'the parity holds a fold');

  // The arrows walk cards then fold: › from the last card opens the first folded thread.
  const { cards } = queueView(reads, { run: ALPHA });
  const last = reads.items.find((item) => item.id === cards.at(-1).id);
  const tabs = tabsOf(reads.runs, reads.items);
  assert.equal(threadWalk(last, reads.items, false, sameDeckAs(tabs, tabFor(tabs, ALPHA), last)).next?.id, folded.id);
});

test('a thread behind a queued ticket is in the fold, counted in the page\'s words', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const { thread } = behindQueued(ALPHA);
  const reads = readDeck();

  for (const run of [null, ALPHA]) {
    const view = queueView(reads, { run });
    assert.deepEqual(view.folded.map((card) => card.id), [thread.id], `folded for ${run}`);
    assert.ok(!view.cards.some((card) => card.id === thread.id), `not a card for ${run}`);
    assert.equal(view.foldSummary, '1 waiting on other tickets', `the summary for ${run}`);
  }
});

test('nothing behind sends no fold summary', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  ask('Only', ALPHA);
  const view = queueView(readDeck(), { run: ALPHA });
  assert.deepEqual(view.folded, []);
  assert.equal(view.foldSummary, undefined);
});

test('an owed press behind a queued ticket stays a card', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const { queued, thread: handoff } = behindQueued(ALPHA);
  const owed = [KIND_GATE1, KIND_GATE2, KIND_SIGNOFF, KIND_STEPS].map((kind) =>
    postStored({ kind, title: `${kind} on Queued`, body: 'Waiting.', repo: ALPHA, ticket: queued.id }));
  const view = queueView(readDeck(), { run: ALPHA });
  for (const thread of owed) assert.ok(view.cards.some((card) => card.id === thread.id), `${thread.kind} is a card`);
  assert.deepEqual(view.folded.map((card) => card.id), [handoff.id], 'only the crew handoff folds');
});

test('the tabs count cards and fold, as the HTML strip', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  // 1 card (the in-hand ticket's question) + 1 folded (the queued ticket's crew handoff).
  const { inHand } = behindQueued(ALPHA);
  postStored({ kind: KIND_QUESTION, title: 'On In hand', body: 'x', repo: ALPHA, ticket: inHand.id });
  const reads = readDeck();
  const tabs = tabsOf(reads.runs, reads.items, reads.agents, reads.added, reads.lanes);
  const counts = tabsRegion({ reads, query: {}, tabs, tab: null, all: false }).tabs.map((each) => [each.code, each.count]);
  assert.deepEqual(counts.map(([, count]) => count), [2, 2], `Overview and the repo tab: ${JSON.stringify(counts)}`);
  const strip = [...pageHtml(reads).match(/<nav class="runs-strip".*?<\/nav>/s)[0].matchAll(/<span class="count">(\d+)<\/span>/g)]
    .map((match) => Number(match[1]));
  assert.deepEqual(counts.map(([, count]) => count), strip, 'equal to the HTML strip');
  const view = queueView(reads, { run: ALPHA });
  assert.deepEqual([view.cards.length, view.folded.length], [1, 1], 'the fixture is 1 card + 1 folded');
});

test('a card\'s preview titles an item id as the thread view does (QA-L5)', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const named = ask('Which port?', ALPHA);
  ask('Second', ALPHA, { body: `follows ${named.id}` });
  const card = queueView(readDeck(), { run: ALPHA }).cards.find((each) => each.title === 'Second');
  assert.equal(card.excerpt, `follows [Which port\\?](/thread/${named.id})`);
});

test('labels come from the server', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  // Two live runs, so no sole run's tab is landed on and the overview labels each card.
  registerRun({ repo: BETA, pid: process.pid });
  const asked = ask('Which port?', ALPHA, { options: ['4321', '4322'] });
  // `steps` is a standing kind now, so a kind this code has never seen is swapped in.
  const unknown = ask('Do these', ALPHA);
  const reads = readDeck();
  reads.items = reads.items.map((item) => (item.id === unknown.id ? { ...item, kind: 'mystery' } : item));

  const cards = queueView(reads, {}).cards;
  const card = (id) => cards.find((each) => each.id === id);

  assert.equal(card(unknown.id).kind, 'mystery');
  assert.equal(card(unknown.id).state, 'posted');
  assert.equal(card(unknown.id).title, 'Do these');
  assert.deepEqual(card(unknown.id).options, [], 'an unknown kind offers no reply option');
  assert.equal(card(asked.id).kind, 'question');
  assert.deepEqual(card(asked.id).options, [
    { label: '4321', confirm: false, recommended: false },
    { label: '4322', confirm: false, recommended: false },
    { label: 'Teach me', confirm: false, recommended: false, dashed: true, quiet: true },
  ]);
  assert.equal(card(asked.id).tab.href, `/?run=${encodeURIComponent(ALPHA)}`, 'the overview names the card\'s tab');
});

test('a card carries which option is recommended', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const asked = ask('Which port?', ALPHA, { options: ['4321', '4322', '4323'], recommended: '4322', body: 'A, B or C\nResearch: none, preference, scope call' });
  const card = queueView(readDeck(), { run: ALPHA }).cards.find((each) => each.id === asked.id);
  assert.deepEqual(card.options.map(({ label, recommended }) => [label, recommended]),
    [['4321', false], ['4322', true], ['4323', false], ['Teach me', false]]);
});

test('a verdict\'s option carries the page\'s confirm step', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const signoff = postItem({ kind: 'signoff', title: 'Ship it?', body: 'Ready?', repo: ALPHA, author: '' });

  const card = queueView(readDeck(), { run: ALPHA }).cards.find((each) => each.id === signoff.id);

  // The page's own confirm row for a verdict's option: `Send “Sign off”?` and a Confirm (render-parts.mjs).
  assert.deepEqual(card.options.find((option) => option.label === 'Sign off'),
    { label: 'Sign off', confirm: true, recommended: false, ask: 'Send “Sign off”?', yes: 'Confirm' });
  assert.deepEqual(card.options.find((option) => option.label === 'Teach me'), { label: 'Teach me', confirm: false, recommended: false, dashed: true, quiet: true },
    'Teach me never confirms');
});

test('a handoff confirms Handoff failed with its kind\'s sentence', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const handoff = postItem({ kind: KIND_HANDOFF, title: 'Handoff', body: 'Stash at run.json.', repo: ALPHA });

  const { options } = queueView(readDeck(), { run: ALPHA }).cards.find((each) => each.id === handoff.id);

  // The row's one shared step comes after every button (render-parts.mjs `renderHandoffChoices`).
  assert.deepEqual(options.find((option) => option.label === HANDOFF_FAILED),
    { label: HANDOFF_FAILED, confirm: true, recommended: false, ask: askFor(KIND_HANDOFF), yes: 'Confirm' });
});

test('only the home screen has a queue: the thread and items pages draw no card and no state line', (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const asked = ask('Which port?', ALPHA);
  const reads = readDeck();

  assert.equal(queueView(reads, { screen: 'home', run: ALPHA }).cards.length, 1, 'home has the card');
  for (const screen of ['thread', 'items']) {
    assert.deepEqual(queueView(reads, { screen, run: ALPHA, id: asked.id }), { cards: [], folded: [], stateLines: [] }, screen);
  }
});

test('the lane lines are in phase order', (t) => {
  tempDeck(t);
  // Strip order is concluding, planning, implementing; the lines read planning, implementing, concluding.
  for (const [repo, state] of [[GAMMA, 'green'], [ALPHA, 'red'], [BETA, 'yellow']]) {
    registerRun({ repo, pid: process.pid });
    const ticket = postStored({ kind: KIND_TICKET, title: `${state} ticket`, body: 'x', repo, state, live: true });
    // An implementing ticket is the co-pilot's to hold, not the pilot's live one.
    if (state === 'yellow') setCoPilot(ticket.id, true);
  }

  const lines = queueView(readDeck(), {}).stateLines;

  assert.deepEqual(lines.map((line) => line.name), ['alpha', 'beta', 'gamma']);
  assert.deepEqual(lines.map((line) => line.ticket), ['red ticket', 'no live ticket', 'green ticket']);
  assert.ok(lines.every((line) => typeof line.state === 'string' && line.state.length > 0));
});

// --- the view sends the web card ---------------------------------------------------------------------------------

const AT = '2026-12-01T10:00:00.000Z';
/** A stored item as the deck holds it; `over` is what the case is about. */
const stored = (kind, over = {}) => ({
  id: 'itm_0000000000c1', kind, title: 'A title', body: 'A body', status: 'open', author: 'pilot', repo: ALPHA, createdAt: AT, replies: [], ...over,
});
const TICKET = stored(KIND_TICKET, { id: 'itm_0000000000a1', title: 'Offline maps', state: 'red', stage: 'planning' });
const said = (text, from = 'user') => ({ text, from, repliedAt: '2026-12-01T11:00:00.000Z' });
/** The card of `item` on a deck that holds it beside `others`. */
const sent = (item, others = [], tab = null) =>
  cardOf(item, { items: [item, ...others], lanes: { coPilots: {}, switches: {} }, tab, back: '/', all: false });
const option = (card, label) => card.options.find((each) => each.label === label);

test('a card names its run, its ticket and where the ticket stands, each with where it opens', () => {
  const card = sent(stored(KIND_QUESTION, { ticket: TICKET.id }), [TICKET], { name: 'alpha', repo: ALPHA });
  assert.equal(card.tab.run, ALPHA);
  assert.deepEqual(card.standing, { id: TICKET.id, title: 'Offline maps', words: 'in hand' });
  const paused = { ...TICKET, paused: { question: 'itm_0000000000b9' } };
  assert.equal(sent(stored(KIND_QUESTION, { ticket: TICKET.id }), [paused]).standing.words, 'paused on itm_0000000000b9');
});

test('a card says how many tickets wait behind its own', () => {
  const behind = (n) => ({ ...TICKET, id: `itm_0000000000d${n}`, startsAfter: [TICKET.id] });
  const holding = (...others) => sent(stored(KIND_QUESTION, { ticket: TICKET.id }), [TICKET, ...others]).standing.holdsUp;
  assert.equal(holding(behind(1)), 'holds up 1 ticket');
  assert.equal(holding(behind(1), behind(2)), 'holds up 2 tickets');
  assert.equal(holding(), undefined);
});

test('a card on a ticket merged away names none, as the page', () => {
  const merged = { ...TICKET, mergedInto: 'itm_0000000000a2' };
  const into = { ...TICKET, id: 'itm_0000000000a2', title: 'Maps' };
  const card = sent(stored(KIND_QUESTION, { ticket: TICKET.id }), [merged, into]);
  assert.equal(card.standing, undefined);
});

test('a blocking card carries the badge apart from its kind', () => {
  const card = sent(stored(KIND_QUESTION, { blocking: true, ticket: TICKET.id }), [TICKET]);
  assert.equal(card.kind, 'question');
  assert.equal(card.badge, 'blocking');
  assert.equal(sent(stored(KIND_QUESTION)).badge, undefined);
});

test('a chain hand-off sets its ticket off and says what starts it', () => {
  const card = sent(stored(KIND_HANDOFF, { title: 'Next run: Offline maps', next: TICKET.id, options: [HANDOFF_FAILED] }), [TICKET]);
  assert.equal(card.setOff, 'Offline maps');
  assert.deepEqual(card.chainNote, [
    { text: 'Typing ' }, { text: '/clear', code: true }, { text: ' in this repository\'s terminal starts this run.' }]);
  assert.equal(card.reply, 'Reply');
  const plainly = sent(stored(KIND_HANDOFF, { title: 'Next run: something else', next: TICKET.id }), [TICKET]);
  assert.equal(plainly.setOff, undefined, 'a renamed ticket is not set off');
  assert.equal(sent(stored(KIND_HANDOFF)).chainNote, undefined);
});

test('a card carries its kind\'s note', () => {
  const gate = stored(KIND_GATE1);
  assert.equal(sent(gate).note, noteFor(gate));
  assert.ok(sent(gate).note.length > 0);
  const away = sent(stored(KIND_QUESTION, { away: true, recommended: 'A & B', options: ['A & B'] }));
  assert.match(away.note, /went with A & B\./, 'the words, never the page\'s escapes');
  assert.equal(sent(stored(KIND_QUESTION)).note, undefined);
});

test('a card says there is more only when its preview was cut', () => {
  assert.equal(sent(stored(KIND_QUESTION, { body: '1\n2\n3\n4\n5\n6\n\n' })).more, undefined);
  assert.equal(sent(stored(KIND_QUESTION, { body: '1\n2\n3\n4\n5\n6\n7' })).more, '…');
  assert.equal(sent(stored(KIND_QUESTION, { body: 'x'.repeat(401) })).more, '…');
  assert.equal(sent(stored(KIND_QUESTION, { body: '' })).more, undefined);
});

test('a steps card says what is still owed', () => {
  const steps = [{ text: 'One', done: AT }, { text: 'Two' }];
  assert.deepEqual(sent(stored(KIND_STEPS, { steps })).owed, ['1 of 2 owed']);
  assert.equal(sent(stored(KIND_STEPS, { steps })).doneLabel, 'Done');
  const closed = sent(stored(KIND_STEPS, { steps, status: 'closed', resolvedAt: AT }));
  assert.equal(closed.owed, undefined);
  assert.equal(closed.doneLabel, undefined);
});

test('a gate carries what it waits on and what was skipped, each with the thread it opens', () => {
  const asked = (n, over) => stored(KIND_QUESTION, { id: `itm_0000000000b${n}`, title: `Q${n} <b>`, ticket: TICKET.id, ...over });
  const gate = stored(KIND_SIGNOFF, { kind: KIND_GATE1, ticket: TICKET.id, options: ['Sign off', 'Not yet'] });
  const card = sent(gate, [TICKET, asked(1, { recommended: 'Yes' }), asked(2, { replies: [said('No')] })]);
  assert.deepEqual(card.asked, [[
    { text: 'Waits on: ' }, { text: 'Q1 <b>', id: 'itm_0000000000b1' }, { text: ' (default: Yes), ' },
    { text: 'Q2 <b>', id: 'itm_0000000000b2' }, { text: ' (no default) (answered, waiting on the pilot)' }]]);
  assert.equal(sent(gate, [TICKET]).asked, undefined);

  const step = asked(3, {
    title: 'Blocked: npm run deploy', blocking: true, recommended: SKIP_IT, status: 'closed', resolvedAt: AT, resolution: 'Skipped.',
    replies: [{ ...said('Skipped.', 'deck'), default: true }],
  });
  assert.deepEqual(sent(stored(KIND_GATE2, { ticket: TICKET.id }), [TICKET, step]).asked, [[
    { text: 'Skipped: npm run deploy (' }, { text: 'itm_0000000000b3', id: 'itm_0000000000b3' }, { text: ')' }]]);
});

test('an answered card remembers the press and which buttons still take one', () => {
  const question = sent(stored(KIND_QUESTION, { options: ['A', 'B'], replies: [said('A')] }));
  assert.deepEqual([option(question, 'A').sent, option(question, 'A').locked], [true, true]);
  assert.deepEqual([option(question, 'B').sent, option(question, 'B').locked], [undefined, true]);
  assert.equal(question.sentMark, '— sent');
  const again = sent(stored(KIND_QUESTION, { options: ['A', 'B'], replies: [said('A'), said('Why A?', 'pilot')] }));
  assert.deepEqual([option(again, 'A').sent, option(again, 'A').locked], [undefined, undefined], 'an agent\'s reply frees the row');

  const gate = (press) => sent(stored(KIND_GATE2, { options: ['Sign off', 'Not yet'], replies: [said(press)] }));
  assert.deepEqual([option(gate('Sign off'), 'Sign off').locked, option(gate('Sign off'), 'Not yet').locked], [true, undefined]);
  assert.deepEqual([option(gate('Not yet'), 'Sign off').locked, option(gate('Not yet'), 'Not yet').locked], [undefined, true]);
});

test('Assume the default is drawn unlike an answer, and an audit and a lesson have no Teach me', () => {
  const blocking = sent(stored(KIND_QUESTION, { blocking: true, recommended: 'A', options: ['A'], ticket: TICKET.id }), [TICKET]);
  const assume = blocking.options.at(-2);
  assert.match(assume.label, /default/i);
  assert.deepEqual([assume.dashed, assume.quiet], [true, undefined]);
  assert.equal(option(blocking, 'A').mark, '(recommended)');
  for (const kind of [KIND_AUDIT, KIND_LESSON]) {
    assert.deepEqual(sent(stored(kind, { options: ['One', 'none'] })).options.map(({ label }) => label), ['One', 'none']);
  }
  assert.deepEqual(sent(stored(KIND_WALKTHROUGH)).options.map(({ label }) => label), ['Sign off']);
});

test('a kind the deck does not know offers Dismiss and Reply', () => {
  const card = sent(stored('mystery'));
  assert.deepEqual([card.dismiss, card.reply], ['Dismiss', 'Reply']);
  const known = sent(stored(KIND_QUESTION));
  assert.deepEqual([known.dismiss, known.reply], [undefined, undefined]);
});

test('a thread the user made carries its Close and the words it asks with', () => {
  assert.deepEqual(sent(stored(KIND_USER)).close, { label: 'Close', ask: 'Close this thread?', yes: 'Confirm' });
  assert.equal(sent(stored(KIND_QUESTION)).close, undefined);
});

test('a settled card says so and offers nothing', () => {
  for (const kind of [KIND_QUESTION, KIND_USER, KIND_GATE2, 'mystery']) {
    const card = sent(stored(kind, { options: ['A'], status: 'closed', resolvedAt: AT, resolution: 'Done.' }));
    assert.deepEqual([card.settled, card.state, card.options, card.close, card.dismiss, card.reply], [true, 'resolved', [], undefined, undefined, undefined], kind);
  }
  assert.equal(sent(stored(KIND_QUESTION)).settled, undefined);
});
