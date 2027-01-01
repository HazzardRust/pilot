/**
 * A ticket's human steps (human-steps L2-L6, ADR 0202): the steps thread's one writer, the report's close that
 * yields to it, the user's Done, and the ticket's one close they share. Beside `store-items.mjs`, which is at
 * its line bar; the closes here are pure on the deck in hand, so they run inside that file's writes.
 */

import { MAX_HUMAN_STEPS, MAX_HUMAN_STEP_CHARS, isOneLine } from './items-bounds.mjs';
import { CLOSED_BY_USER, KIND_STEPS, KIND_TICKET, isOpen, messagesOf, sameRepo, stateOf } from './items.mjs';
import { ticketFinished } from './reminders.mjs';
import { DeckRefusal, newItemId, readDeck, refuseCredentials, requireText, touchRuns, writeDeck } from './store-core.mjs';

/** A ticket no longer held: neither live (L9) nor its walkthrough's to conclude (yellow-never-idle). */
function releaseTicket(ticket) {
  delete ticket.live;
  delete ticket.concludedBy;
}

/** A ticket's one close (human-steps §3 Seams): the report's, and a steps thread's Done. */
function closeTicket(ticket, by, at) {
  releaseTicket(ticket);
  ticket.state = 'closed';
  ticket.resolution = `closed by ${by}`;
  ticket.resolvedAt = at;
}

/** The open steps thread naming a ticket, if any. */
const openStepsOn = (items, ticketId) => items.find((each) => each?.kind === KIND_STEPS && each.ticket === ticketId && isOpen(each));

/** A closing report's close of its ticket (L2): released and left green while an open steps thread names it, else closed. Either way the ticket has finished. */
export function reportCloses(deck, ticket, report) {
  if (openStepsOn(deck.items, ticket.id)) releaseTicket(ticket);
  else closeTicket(ticket, report.id, report.postedAt);
  ticketFinished(deck, ticket, report);
}

/**
 * A steps thread's first owner (steps-thread-explorer L3, ADR 0278): one with no stored owner becomes the explorer's, in
 * the caller's write of the user's reply; one a pass or the fallback gave the pilot stays the pilot's. A thread posted before
 * this feature is stored the pilot's, so one with no earlier user reply is claimed too: the fallback and the explorer's pass
 * follow a user reply (a pilot-to-qa-and-back pass before any reply is the accepted miss). Any other item is untouched.
 */
export function claimForExplorer(item) {
  if (item?.kind !== KIND_STEPS) return;
  const firstReply = messagesOf(item).filter((message) => message?.from === 'user').length <= 1;
  if (item.owner === undefined || (item.owner === 'pilot' && firstReply)) item.owner = 'explorer';
}

/** Done (L4): the steps thread and its ticket in the caller's one write, with no reply and no `seq`, so no waiter is handed it. */
export function doneOn(deck, steps, at) {
  Object.assign(steps, { resolution: CLOSED_BY_USER, resolvedAt: at });
  const ticket = deck.items.find((each) => each?.kind === KIND_TICKET && each.id === steps.ticket);
  if (ticket && isOpen(ticket)) closeTicket(ticket, steps.id, at);
}

/**
 * The user's tick on step `n` (1-based) of an open steps thread (fewest-user-steps L4, L5): `done` stores the tick's
 * ISO time on that step, and `false` removes it. The one writer of a step's `done`; it closes nothing (A2), so Done
 * stays the thread's one close. Refuses anything but an open steps thread and an integer `n` among its steps.
 */
export function tickStep(id, n, done) {
  if (typeof done !== 'boolean') throw new DeckRefusal('a tick is done or not done');
  const deck = readDeck();
  const item = deck.items.find((each) => each?.id === id);
  if (!item) throw new DeckRefusal(`no item ${id} to tick`);
  if (item.kind !== KIND_STEPS) throw new DeckRefusal(`${id} is not a steps thread, so it has no steps to tick`);
  if (!isOpen(item)) throw new DeckRefusal(`${id} is closed, so its ticks are kept as they were`);
  const steps = Array.isArray(item.steps) ? item.steps : [];
  if (!Number.isInteger(n) || n < 1 || n > steps.length) throw new DeckRefusal(`a step of ${id} is 1 to ${steps.length}, not ${n}`);
  const { done: was, ...step } = steps[n - 1];
  if (done === (typeof was === 'string')) return item; // already as asked: a second press keeps the first tick's time
  steps[n - 1] = done ? { ...step, done: new Date().toISOString() } : step;
  writeDeck(deck);
  return item;
}

/**
 * Post a ticket's human steps (L2, L3, L5): the one writer of a steps thread, which `deck_post` refuses. The ticket
 * is an open green one in `repo` with no open steps thread; 1 to 20 steps, each one trimmed line of 1 to 300
 * characters, none carrying a credential. Stored as `{ text }` so a later tick is a field (L5). `unwritten` is
 * a deck the caller writes: the closing report's, whose post puts the thread on before itself.
 */
export function postSteps({ ticket: ticketId, repo, title, steps }, unwritten) {
  requireText('title', title);
  requireText('repo', repo);
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_HUMAN_STEPS) {
    throw new DeckRefusal(`a steps thread carries 1 to ${MAX_HUMAN_STEPS} steps, not ${Array.isArray(steps) ? steps.length : 'none'}`);
  }
  const texts = steps.map((step, index) => {
    const text = typeof step?.text === 'string' ? step.text.trim() : '';
    if (text.length < 1 || text.length > MAX_HUMAN_STEP_CHARS) throw new DeckRefusal(`step ${index + 1} is 1 to ${MAX_HUMAN_STEP_CHARS} characters, not ${text.length}`);
    if (!isOneLine(text)) throw new DeckRefusal(`step ${index + 1} is one line`);
    return text;
  });
  refuseCredentials('these steps', `${title}\n${texts.join('\n')}`);
  const deck = unwritten ?? readDeck();
  const ticket = deck.items.find((each) => each?.id === ticketId);
  if (ticket?.kind !== KIND_TICKET || !['green', 'small'].includes(stateOf(ticket))) {
    throw new DeckRefusal(`a steps thread's ticket is an open green or small ticket, and ${ticketId} is ${ticket?.kind === KIND_TICKET ? stateOf(ticket) : 'not a ticket here'}`);
  }
  if (!sameRepo(ticket.repo, repo)) throw new DeckRefusal(`a steps thread's ticket is in its own directory, and ${ticket.id} is in another`);
  const twin = openStepsOn(deck.items, ticket.id);
  if (twin) throw new DeckRefusal(`${ticket.id} already has an open steps thread, ${twin.id}`);
  const item = {
    id: newItemId(),
    kind: KIND_STEPS,
    title,
    body: 'Do these by hand, then press Done.',
    steps: texts.map((text) => ({ text })),
    ticket: ticket.id,
    repo: ticket.repo,
    postedAt: new Date().toISOString(),
    replies: [],
  };
  deck.items.push(item);
  touchRuns(deck, item.repo);
  if (!unwritten) writeDeck(deck);
  return item;
}
