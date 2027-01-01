/**
 * A ticket entering a stage (stage-queue-tail, L2-L4, A1, A2): its state and its place in its repository's queue of
 * that stage, which is deck order, in the caller's one write, on the deck in hand.
 */

import { EVENTS } from '../hooks/lib/deck-events.js';
import { stateOf, ticketQueueOf } from './items.mjs';
import { DeckRefusal, releaseIn, seqOf } from './store-core.mjs';

/**
 * One deck line, for the caller to store. It names its `event`, one of `EVENTS`, or is refused (deck-message-events
 * spec 3). One that wakes is `from: 'deck'` with the next `seq`: it wakes the pilot once and never reads as the user
 * (L7). One that asks for nothing is quiet, the deck's byline and no `seq`, and wakes nobody (spec 4, ADR 0111).
 */
export function deckLine(deck, event, text, at) {
  if (event === undefined) throw new DeckRefusal('a deck line names its event');
  if (!Object.hasOwn(EVENTS, event)) throw new DeckRefusal(`unknown deck event "${event}"`);
  if (!EVENTS[event].wakes) return { from: 'pilot', author: 'deck', event, text, repliedAt: at };
  return { from: 'deck', author: 'deck', event, text, repliedAt: at, seq: (deck.seq = seqOf(deck) + 1) };
}

/**
 * `ticket` turns `state`; already in it, nothing changes (L4). Its place: 'tail' after the queue's last ticket, or where
 * it stands when it is already past it; 'head' before the first (the resume); 'landed' before the first ticket with no
 * `greenAt` or a later one, else the tail (A2). A first green entry stamps `greenAt`, never rewritten or cleared.
 */
export function enterStage(deck, ticket, state, place = 'tail') {
  if (stateOf(ticket) === state) return;
  const queue = ticketQueueOf(deck.items, ticket.repo, state);
  ticket.state = state;
  delete ticket.parkedAt; // it was parked in the stage it leaves
  if (state === 'green') ticket.greenAt ??= new Date().toISOString();
  else delete ticket.concludedBy;
  const landsAfter = (item) => item.greenAt === undefined || (ticket.greenAt !== undefined && item.greenAt > ticket.greenAt);
  const before = place === 'head' ? queue[0] : place === 'landed' ? queue.find(landsAfter) : undefined;
  const from = deck.items.indexOf(ticket);
  deck.items.splice(from, 1);
  const tail = deck.items.indexOf(queue.at(-1));
  deck.items.splice(before ? deck.items.indexOf(before) : Math.max(from, tail + 1), 0, ticket);
}

/**
 * The concluding move (yellow-never-idle L2), a gate2's and a concluding walkthrough's one path: the ticket turns green
 * and, a hand-back like `needTicket`'s, releases its co-pilot in the caller's write (clear-waits-co-pilot L8). `by` is the
 * concluding walkthrough's id, kept as `concludedBy` while the ticket stays green (a gate2 passes none).
 */
export function concludeOn(deck, ticket, by) {
  if (stateOf(ticket) === 'small') return; // a small job takes no lane, the concluding one included (small.mjs)
  enterStage(deck, ticket, 'green');
  if (by !== undefined) ticket.concludedBy = by;
  releaseIn(deck, ticket.repo, ticket.id);
}
