/**
 * The inbox notice is worded from the deck line's event (deck-message-events spec 2): S1's `readDeckLine` names it and
 * says the one thing to do, and a deck line never reads as the user.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');

const inbox = require('../inbox-alert.js');
const { EVENT, EVENTS } = require('../lib/deck-events.js');

/** The deck's own line, imported, so this pin follows its wording rather than a copy of it. */
const reportDue = import('../../deck/items-bounds.mjs').then(function (bounds) { return bounds.REPORT_DUE; });

test('the report-due line asks for findings only', async () => {
  // Human steps reach the user's steps thread as they arise (human-steps S4), never through the report.
  assert.doesNotMatch(await reportDue, /human step/i);
});

test('the next tool call shows report due', async () => {
  const REPORT_DUE = await reportDue;
  const line = { itemId: 'itm_r', title: 'Closing report: x', owner: 'pilot', kind: 'report', from: 'deck', author: 'deck', text: REPORT_DUE, seq: 7 };
  const told = inbox.notice([line], null);
  const said = told.systemMessage + '\n' + told.additionalContext;

  assert.match(told.additionalContext, /^SYSTEM NOTICE: .*report due/);
  assert.match(told.systemMessage, /report due/i);
  assert.match(told.additionalContext, /Findings:/, 'says how to answer it');
  assert.doesNotMatch(said, /ended short/, 'not a landing');
  assert.doesNotMatch(said, /the user (has answered|replied)/, 'never told as the user');
  assert.doesNotMatch(said, /gate2/, 'answered on the report, not a gate2');
});

/** A deck line as a wait hands it over, tagged with `event` unless none is given. */
const deckMessage = (event, more) => ({
  itemId: 'itm_t', title: 'Ticket x', owner: 'pilot', kind: 'ticket', from: 'deck', author: 'deck',
  ...(event && { event }), text: 'the line as written', seq: 9, ...more,
});

test('a ticket\'s deck message is not a landing', () => {
  const events = Object.keys(EVENTS).filter((name) => EVENTS[name].wakes && name !== EVENT.landingShort);
  assert.equal(events.length, 14);
  for (const event of events) {
    // The quoted words may hold "landing" (drift's do); the label and the next step do not.
    const text = event === EVENT.driftAfterLanding ? 'Drift after this landing: itm_a is behind' : 'the line as written';
    const told = inbox.notice([deckMessage(event, { text })], null);
    const { says, next } = EVENTS[event];

    assert.ok(told.additionalContext.includes(text), event + ': quoted');
    assert.doesNotMatch(told.systemMessage + '\n' + told.additionalContext.replace(text, ''), /landing/i, event);
    assert.ok(told.systemMessage.toLowerCase().includes(says.toLowerCase()), event + ': status line says');
    assert.ok(told.additionalContext.includes(says), event + ': says');
    assert.ok(told.additionalContext.includes(next), event + ': next');
  }
});

test('a default reads as a default', () => {
  const thread = { id: 'itm_t', kind: 'question', replies: [] };
  for (const event of [EVENT.defaultTaken, undefined]) {
    const told = inbox.notice([deckMessage(event, { kind: 'question', default: true, text: 'Keep it' })], [thread]);
    const said = told.systemMessage + '\n' + told.additionalContext;

    assert.match(told.systemMessage, /default/i, String(event));
    assert.match(told.additionalContext, /Carry on with the default\./, String(event));
    assert.doesNotMatch(said, /gate2|landing/i, String(event));
  }
});

test('a short landing still asks for the gate2', () => {
  const told = inbox.notice([deckMessage(EVENT.landingShort, { kind: 'gate2', text: 'NOT landed: x' })], null);

  assert.match(told.systemMessage, /landing ended short/i);
  assert.match(told.additionalContext, /landing ended short/);
  assert.match(told.additionalContext, /deck_reply on its gate2/);
});

test('a mixed batch says messages', () => {
  const typed = { itemId: 'itm_u', title: 'Which port', owner: 'pilot', kind: 'question', from: 'user', text: 'use 4322', seq: 10 };
  const told = inbox.notice([deckMessage(EVENT.idle), typed], null);
  const [line, reply] = ['itm_t — ', 'itm_u — '].map((id) => told.additionalContext.split('\n\n').find((part) => part.startsWith(id)));

  assert.match(told.systemMessage, /2 messages on the deck/);
  assert.match(told.additionalContext, /^SYSTEM NOTICE: 2 messages on the deck/);
  assert.doesNotMatch(told.additionalContext, /the user has answered/);
  assert.match(line, /\(idle; the deck wrote this, not the user\)/);
  assert.ok(line.includes(EVENTS[EVENT.idle].next));
  assert.match(reply, /use 4322/);
  assert.doesNotMatch(reply, /the deck wrote this/);
});

test('no open read, still labelled', () => {
  const told = inbox.notice([deckMessage(EVENT.laneFreed)], null);

  assert.match(told.systemMessage, /lane freed/i);
  assert.match(told.additionalContext, /^SYSTEM NOTICE: .*lane freed/);
});

test('an untagged line is read by the thread it is on', () => {
  const refused = { id: 'itm_t', kind: 'gate2', landing: { state: 'refused' }, replies: [] };
  const line = deckMessage(undefined, { kind: 'gate2', text: 'NOT landed: x' });

  assert.match(inbox.notice([line], [refused]).additionalContext, /deck_reply on its gate2/);
  assert.doesNotMatch(inbox.notice([line], null).additionalContext, /landing|gate2/);
});
