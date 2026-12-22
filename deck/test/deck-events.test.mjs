/**
 * S1 of deck-message-events (spec 1, 3): every line the deck writes names its event, and `threadState` reads the
 * event's label, so only a short landing says `landing ended short`. A line stored before events is read by what it
 * already carries, with no rewrite.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { EVENT, EVENTS, isQuiet, readDeckLine } from '../../hooks/lib/deck-events.js';
import { REPORT_DUE } from '../items-bounds.mjs';
import { KIND_GATE2, KIND_QUESTION, threadState } from '../items.mjs';
import { beginLanding, postItem, settleLanding } from '../store.mjs';
import { noteDeck } from '../store-items.mjs';
import { deckLine } from '../store-stage.mjs';
import { aTicket, takeLive, tempDeck } from '../testUtils.mjs';

const DECK = path.resolve(import.meta.dirname, '..');
const SHORT = 'landing ended short';
const REPLANNED = 'Replanned at bbe99fa by pilot: unchanged';
const untagged = (text, extra = {}) => ({ from: 'deck', author: 'deck', text, repliedAt: '2026-12-15T10:00:00.000Z', seq: 1, ...extra });
const gate2 = () => postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', pr: '#250', sha: '0305827', ticket: takeLive(aTicket('Lands', 'green').id).id });

test('a tagged replan is not a landing', (t) => {
  tempDeck(t);
  const ticket = noteDeck(aTicket('Replanned one', 'yellow').id, EVENT.replanned, REPLANNED);
  assert.equal(ticket.replies.at(-1).event, 'replanned');
  assert.equal(threadState(ticket), 'posted', 'it asks for nothing, so the state is the one before it');
  assert.equal(threadState(noteDeck(gate2().id, EVENT.landingShort, 'NOT landed: npm test failed')), SHORT);
});

test('a landing names its event as it runs and as it ends', (t) => {
  tempDeck(t);
  const gate = gate2();
  const running = beginLanding(gate.id, { worktree: 'C:/x-land' }).replies.at(-1);
  assert.deepEqual([running.event, running.from, running.seq], ['landing-progress', 'pilot', undefined], 'its stored shape is unchanged');
  const ended = settleLanding(gate.id, { ok: false, code: 1, line: 'NOT landed: refused' });
  assert.equal(ended.replies.at(-1).event, 'landing-short');
  assert.equal(threadState(ended), SHORT);
});

test('old lines read without a rewrite', () => {
  const on = (kind, line, extra = {}) => threadState({ id: 'itm_a', kind, postedAt: '2026-12-15T09:00:00.000Z', replies: [line], ...extra });
  assert.equal(on('ticket', untagged(REPLANNED)), 'deck note');
  assert.equal(on('report', untagged(REPORT_DUE)), 'awaiting findings');
  assert.equal(on(KIND_QUESTION, untagged('Stashed itm_b')), 'paused');
  assert.equal(on(KIND_GATE2, untagged('NOT landed'), { landing: { state: 'refused' } }), SHORT);
  assert.equal(on(KIND_GATE2, untagged('lane freed: itm_b'), { landing: { state: 'landed' } }), 'deck note');
  assert.equal(readDeckLine(untagged('Skip it', { default: true }), { kind: KIND_QUESTION }).event, 'default-taken');
  assert.equal(readDeckLine(untagged(REPLANNED)).event, 'note', 'with no item to read');
  assert.equal(readDeckLine(untagged('x', { event: 'constructor' })).event, 'note', 'an event this deck does not know');
});

test('no writer goes untagged', () => {
  const deck = { seq: 4 };
  assert.throws(() => deckLine(deck, undefined, 'x', 'now'), /a deck line names its event/);
  assert.throws(() => deckLine(deck, 'nope', 'x', 'now'), /unknown deck event "nope"/);
  assert.throws(() => deckLine(deck, 'constructor', 'x', 'now'), /unknown deck event "constructor"/);
  assert.equal(deck.seq, 4, 'a refused line takes no seq');
  assert.deepEqual(deckLine(deck, EVENT.idle, 'x', 'now'), { from: 'deck', author: 'deck', event: 'idle', text: 'x', repliedAt: 'now', seq: 5 });

  const UNNAMED = /author: 'deck'(?!,\s*event\b)/;
  for (const byHand of ["{ text, author: 'deck' }", "{ author: 'deck',\n  text }"]) assert.match(byHand, UNNAMED);
  // `note(` is a writer only where it stands for `noteDeck`; `noteDeck`'s own `deckLine` call forwards its caller's event.
  const calls = [];
  for (const file of fs.readdirSync(DECK).filter((name) => name.endsWith('.mjs'))) {
    const source = fs.readFileSync(path.join(DECK, file), 'utf8');
    assert.doesNotMatch(source, UNNAMED, `${file} writes a deck line by hand with no event`);
    const names = source.includes('note = noteDeck') ? 'deckLine|noteDeck|note' : 'deckLine|noteDeck';
    for (const [, before, call] of source.matchAll(new RegExp(`(function )?\\b((?:${names})\\([^\\n]*)`, 'g'))) {
      if (!before && !call.startsWith('deckLine(deck, event, ')) calls.push({ file, call });
    }
  }
  const eventOf = (call) => /^\w+\([^,]+, EVENT\.(\w+), /.exec(call)?.[1];
  assert.deepEqual(calls.filter(({ call }) => !Object.hasOwn(EVENT, eventOf(call) ?? '')), [], 'each passes an EVENT');
  assert.equal(calls.length, 20);
});

test('every event has its labels', () => {
  assert.deepEqual(Object.values(EVENT).sort(), Object.keys(EVENTS).sort());
  assert.equal(Object.keys(EVENTS).length, 19);
  for (const [name, { state, says, next }] of Object.entries(EVENTS)) {
    for (const label of [state, says, next]) assert.ok(typeof label === 'string' && label.trim() !== '', name);
    assert.equal(`${state} ${says} ${next}`.includes(SHORT), name === 'landing-short', name);
  }
  const quiet = Object.keys(EVENTS).filter((name) => !EVENTS[name].wakes).sort();
  assert.deepEqual(quiet, ['drift-kept', 'landing-progress', 'pr-opened', 'replanned', 'worktrees-pruned']);
});

test('a quiet message is the deck\'s and has no seq', () => {
  assert.equal(isQuiet({ from: 'pilot', author: 'deck', text: 'x' }), true);
  assert.equal(isQuiet(untagged('x')), false);
  assert.equal(isQuiet({ from: 'pilot', author: 'pilot', text: 'x' }), false);
  assert.equal(isQuiet(undefined), false);
});
