/**
 * rune-deck-ui S7: the queue region of the view is the page's queue, its labels are the server's, and its state
 * lines run in phase order (spec 2, 6b, 11). Every test takes its own store directory; never port 4321.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { HANDOFF_FAILED, KIND_CREW_HANDOFF, KIND_GATE1, KIND_GATE2, KIND_HANDOFF, KIND_QUESTION, KIND_SIGNOFF, KIND_STEPS, KIND_TICKET, KIND_USER, askFor } from '../items.mjs';
import { aTicket, postStored, takeLive, tempDeck } from '../testUtils.mjs';

const { postItem, registerRun, setCoPilot } = await import('../store.mjs');
const { renderHomePage, sameDeckAs, threadWalk } = await import('../ui/render-pages.mjs');
const { tabFor, tabsOf } = await import('../tabs.mjs');
const { queueView } = await import('../view/queue.mjs');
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
    { label: 'Teach me', confirm: false, recommended: false },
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
  assert.deepEqual(card.options.find((option) => option.label === 'Teach me'), { label: 'Teach me', confirm: false, recommended: false },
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
  assert.deepEqual(lines.map((line) => line.ticket), ['red ticket', undefined, 'green ticket']);
  assert.ok(lines.every((line) => typeof line.state === 'string' && line.state.length > 0));
});

const { cardOf } = await import('../view/queue.mjs');
const { renderCard } = await import('../ui/render-cards.mjs');
const AT = '2026-12-01T00:00:00.000Z';
const LANES = { coPilots: {}, switches: {} };
const stored = (id, kind, extra = {}) => ({ id, kind, title: `The ${kind}`, body: 'Words.', repo: ALPHA, postedAt: AT, replies: [], ...extra });
const said = (text) => ({ from: 'user', text, repliedAt: AT, deliveredAt: AT });
/** `item`'s card in a deck also holding `others`: the view's, and the page's HTML beside it. */
const both = (item, others = []) => {
  const items = [item, ...others];
  return { card: cardOf(item, { items, lanes: LANES, tab: null, back: '/', all: false }), html: renderCard(item, { items, lanes: LANES }) };
};
const marks = (card) => card.options.map(({ label, locked, sent }) => [label, locked ?? false, sent ?? false]);

test('a card carries its type note, its chain note and the mark of a cut preview', () => {
  const ticket = stored('itm_0000000000a1', KIND_TICKET, { title: 'Ship & sail', state: 'red' });
  const { card } = both(stored('itm_0000000000a2', KIND_HANDOFF,
    { title: 'Next run: Ship & sail', next: ticket.id, options: [HANDOFF_FAILED], body: '1\n2\n3\n4\n5\n6\n7' }), [ticket]);
  assert.equal(card.chainNote, 'Typing `/clear` in this repository\'s terminal starts this run.');
  assert.match(card.typeNote, /\S/);
  assert.equal(card.titleRef, 'Ship & sail');
  assert.equal(card.more, '…');
  assert.equal(card.reply, 'Reply', 'a handoff\'s way into its box');
  const plain = both(stored('itm_0000000000a3', KIND_QUESTION)).card;
  for (const name of ['chainNote', 'typeNote', 'titleRef', 'more', 'reply', 'dismiss', 'asked', 'blocking', 'settled', 'reportOwed']) {
    assert.equal(plain[name], undefined, name);
  }
});

test('a blocking question\'s badge is its own word, and the deck\'s own offers are named', () => {
  const { card } = both(stored('itm_0000000000b1', KIND_QUESTION, { blocking: true, options: ['A', 'B'], recommended: 'A' }));
  assert.deepEqual([card.kind, card.blocking], ['question', 'blocking']);
  assert.deepEqual(card.quiet, ['Teach me']);
  assert.deepEqual(card.dashed, card.options.map(({ label }) => label).slice(2), 'every option past the pilot\'s own two');
});

test('an answered question is locked with its answer marked, until the pilot speaks', () => {
  const asked = stored('itm_0000000000c1', KIND_QUESTION, { options: ['A', 'B'], replies: [said('A')] });
  assert.deepEqual(marks(both(asked).card), [['A', true, true], ['B', true, false], ['Teach me', true, false]]);
  const answered = { ...asked, replies: [said('A'), { from: 'pilot', author: 'pilot', text: 'Sure?', repliedAt: AT }] };
  assert.ok(marks(both(answered).card).every(([, locked, sent]) => !locked && !sent));
  const signed = stored('itm_0000000000c2', KIND_GATE1, { options: ['Sign off', 'Not yet'], replies: [said('Sign off')] });
  assert.deepEqual(marks(both(signed).card).slice(0, 2), [['Sign off', true, true], ['Not yet', false, false]], 'a signed gate can still be withdrawn');
});

test('an option whose own words say disabled is not locked by them', () => {
  const { card } = both(stored('itm_0000000000c3', KIND_QUESTION, { options: ['Leave it disabled', 'Enable it'] }));
  assert.deepEqual(marks(card), [['Leave it disabled', false, false], ['Enable it', false, false], ['Teach me', false, false]]);
});

test('a gate names what it waits on, each a way into its thread', () => {
  const ticket = stored('itm_0000000000d1', KIND_TICKET, { title: 'Ship it', state: 'red' });
  const ask = stored('itm_0000000000d2', KIND_QUESTION, { title: 'Which <port>?', ticket: ticket.id, blocking: true });
  const { card, html } = both(stored('itm_0000000000d3', KIND_GATE1, { ticket: ticket.id, options: ['Sign off', 'Not yet'] }), [ticket, ask]);
  assert.match(html, /Waits on: /, 'the page draws the line');
  assert.deepEqual(card.asked, [[{ text: 'Waits on: ' }, { text: 'Which <port>?', id: ask.id }]]);
  assert.equal(card.ticketId, ticket.id);
});

test('an unknown kind offers Dismiss and Reply, and a closed card is settled with no press', () => {
  const { card } = both(stored('itm_0000000000e1', 'mystery'));
  assert.deepEqual([card.dismiss, card.reply, card.options], ['Dismiss', 'Reply', []]);
  const closed = both(stored('itm_0000000000e2', 'mystery', { resolvedAt: AT, resolution: 'Done.' })).card;
  assert.deepEqual([closed.settled, closed.dismiss, closed.reply], [true, undefined, undefined]);
});

test('a ticket whose gate2 landed says its report is owed', () => {
  const ticket = stored('itm_0000000000f1', KIND_TICKET, { state: 'green' });
  const gate = stored('itm_0000000000f2', KIND_GATE2, { ticket: ticket.id, landing: { state: 'landed' }, resolvedAt: AT });
  assert.equal(both(ticket, [gate]).card.reportOwed, 'report owed');
});

test('the words of the card\'s own controls and counts are the page\'s', () => {
  const steps = both(stored('itm_0000000000a4', KIND_STEPS, { steps: [{ text: 'One' }, { text: 'Two', done: AT }] })).card;
  assert.deepEqual([steps.stepsOwed, steps.doneLabel], ['1 of 2 owed', 'Done']);
  const user = both(stored('itm_0000000000a5', KIND_USER)).card;
  assert.deepEqual(user.close, { label: 'Close', ask: 'Close this thread?', yes: 'Confirm' });
  const asked = both(stored('itm_0000000000a6', KIND_QUESTION, { options: ['A', 'B'], recommended: 'B' })).card;
  assert.equal(asked.recommendedMark, '(recommended)');
  for (const name of ['stepsOwed', 'doneLabel', 'close']) assert.equal(asked[name], undefined, name);
});

test('a card\'s ticket line names the part that is the ticket\'s title, the way into its thread', () => {
  const ticket = stored('itm_0000000000a7', KIND_TICKET, { title: 'Ship <it> & sail', state: 'red' });
  const { card } = both(stored('itm_0000000000a8', KIND_QUESTION, { ticket: ticket.id }), [ticket]);
  assert.equal(card.ticketRef, 'Ship <it> & sail');
  assert.ok(card.ticket.startsWith(`${card.ticketRef} `), card.ticket);
});
