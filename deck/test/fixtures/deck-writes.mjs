/**
 * Twenty-eight writes through the store's own functions, with the clock, the ids and the process id fixed, so two
 * stores given them hold the same deck. `deck-writes.json` is that deck as the store before the database wrote it
 * (982e3a58): record it again only from that commit.
 */

import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { hostPlatform } from '../../../hooks/lib/platform.js';
import { defaultRoots, encodePath, toStored } from '../../store-codec.mjs';
import { readDeck, writeDeck } from '../../store-core.mjs';
import { enterStage } from '../../store-stage.mjs';
import {
  addPilotMessage, addReply, cancelSwitch, closeItem, createThread, markDelivered, moveTicket, noteLanding, parkTicket, postItem,
  registerRun, reopenItem, repliesSince, requestSwitch, resolveItem, setBudget, setCoPilot, setSlices, takeTicket,
} from '../../store.mjs';

const START = Date.parse('2026-12-01T08:00:00.000Z');
const TICKET_BODY = '> do the thing\n\n1. It is done. *The test shows it.*\n\nThread itm_d2f9ed260436.';

/** One write that no store function makes alone: `edit` on the thread `id`. */
const edit = (id, change) => {
  const deck = readDeck();
  change(deck.items.find((item) => item.id === id), deck);
  writeDeck(deck);
};

/** Plays the writes on the store in use, calling `after(n)` when write `n` is saved. */
export function playWrites(t, after = () => {}) {
  const alpha = path.join(os.homedir(), 'work', 'alpha');
  const beta = path.join(os.homedir(), 'work', 'beta');
  let ids = 0;
  t.mock.method(crypto, 'randomBytes', (size) => Buffer.from(String((ids += 1)).padStart(size * 2, '0'), 'hex'));
  t.mock.timers.enable({ apis: ['Date'], now: START });
  const ticket = (title) => postItem({ kind: 'ticket', title, body: TICKET_BODY, repo: alpha });
  const at = {};
  const writes = [
    () => { at.run = registerRun({ repo: alpha, pid: process.pid, session: 'sess-alpha' }); },
    () => registerRun({ repo: beta, pid: process.pid }),
    () => { at.one = ticket('The first'); },
    () => { at.two = ticket('The second'); },
    () => { at.three = ticket('The third'); },
    () => { at.ask = postItem({ kind: 'question', title: 'Which one?', body: 'Grün or blue – “pick” one.', options: ['Green', 'Blue'], recommended: 'Green', repo: alpha }); },
    () => { at.note = postItem({ kind: 'report', title: 'A report', body: 'It is so.', repo: beta }); },
    () => moveTicket(at.three.id, 'up'),
    () => takeTicket(at.one.id),
    () => addReply(at.ask.id, 'Blue'),
    () => addPilotMessage(at.ask.id, 'Blue it is.'),
    () => markDelivered(repliesSince(0).replies, 'pilot'),
    () => resolveItem(at.ask.id, 'blue'),
    () => reopenItem(at.ask.id),
    () => closeItem(at.ask.id),
    () => setSlices(at.run.id, [{ slice: 'S1', state: 'building' }], 'one thing', { slug: 'one-thing', ticket: at.one.id, worktree: path.join(alpha, 'wt') }),
    () => setSlices(at.run.id, [{ slice: 'S1', state: 'planned' }], 'other thing', { slug: 'other-thing' }),
    () => setSlices(at.run.id, [{ slice: 'S2', state: 'building' }], 'one thing', { slug: 'one-thing' }),
    () => setBudget(alpha, { main: 6 }),
    () => createThread({ name: 'A chat of mine', repo: alpha }),
    () => requestSwitch(alpha, at.two.id),
    () => cancelSwitch(alpha, at.two.id),
    () => requestSwitch(alpha, at.three.id),
    () => edit(at.two.id, (item, deck) => enterStage(deck, item, 'yellow')),
    () => setCoPilot(at.two.id, true),
    () => edit(at.one.id, (item) => { item.landing = { pid: 4242, startedAt: new Date().toISOString() }; }),
    () => noteLanding(alpha, at.one.id, { ok: true, line: 'merged' }),
    () => resolveItem(at.note.id, 'read'),
  ];
  writes.forEach((write, n) => {
    t.mock.timers.tick(60_000);
    write();
    after(n + 1);
  });
}

/** `deck` as text any machine reads the same: its paths against the roots and this process's id by name. */
export function portable(given) {
  // The recorded deck is older than the times its rows carry now (run-facts S1).
  const timeless = (held) => (Array.isArray(held?.slices) ? { ...held, slices: held.slices.map(({ at, ...row }) => row) } : held);
  const deck = { ...given, runs: given.runs?.map(timeless), records: given.records?.map((entry) => ({ ...entry, record: timeless(entry.record) })) };
  const roots = defaultRoots(os.homedir(), hostPlatform());
  const { stored, machine } = toStored(deck, roots);
  const keyed = (map) => Object.fromEntries(Object.entries(map ?? {}).map(([key, value]) => [encodePath(key, roots), value]));
  const sessions = Object.fromEntries(Object.entries(machine.sessions).map(([id, own]) => [id, { ...own, pid: own.pid === process.pid ? 'this process' : own.pid }]));
  return JSON.parse(JSON.stringify({ stored, machine: { ...machine, sessions, coPilots: keyed(machine.coPilots), switches: keyed(machine.switches) } }));
}
