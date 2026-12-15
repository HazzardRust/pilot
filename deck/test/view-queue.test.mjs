/**
 * rune-deck-ui S7: the queue region of the view is the page's queue, its labels are the server's, and its state
 * lines run in phase order (spec 2, 6b, 11). Every test takes its own store directory; never port 4321.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { HANDOFF_FAILED, KIND_CREW_HANDOFF, KIND_GATE1, KIND_GATE2, KIND_HANDOFF, KIND_QUESTION, KIND_SIGNOFF, KIND_STEPS, KIND_TICKET, askFor } from '../items.mjs';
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
  const tabs = tabsOf(reads.runs, reads.items, reads.numbers, reads.agents, reads.added, reads.lanes);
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
