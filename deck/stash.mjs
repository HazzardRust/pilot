/**
 * The stash seam (stuck-stash §3 Seams; L3, L4): when the deck stashes a held ticket on an unanswered blocking item,
 * and the answer that brings it back. `stashesDue` is pure over one snapshot; `fireStash` writes on a timer; `resumeIn`
 * is pure on the deck in hand, so it rides `addReply`'s one write.
 */

import { KIND_QUESTION, KIND_TICKET, KIND_WALKTHROUGH, isAnswered, isBlocking, isOpen, isPaused, messagesOf, pausedOn } from './items.mjs';
import { yieldsDue } from './lanes.mjs';
import { sameRepo } from './runs.mjs';
import { isPilotClose } from './blocked-shape.mjs';
import { deckLine, enterStage } from './store-stage.mjs';
import { yieldTicket } from './store-tickets.mjs';

/**
 * The user's answer resumes a paused ticket (blocked-yellow-yields spec 3; §2, A3), pure on the deck in hand, so it is
 * part of `addReply`'s one write: once the question or walkthrough (never-stuck spec 8) naming the ticket, the item that paused it, open or closed, and
 * every other open blocking item naming it carry a message from the user (or, for a question, the pilot's close, blocking-close spec 2), the ticket turns yellow, loses `paused`, and moves in `deck.items` before its
 * repository's first yellow ticket, and its thread gets one `Resumed <id>` deck line for the pilot's wait, in the same
 * write (stuck-stash spec 3, L3). Returns the ticket, or undefined when nothing resumed.
 */
export function resumeIn(deck, question) {
  const ticket = (question?.kind === KIND_QUESTION || question?.kind === KIND_WALKTHROUGH) && deck.items.find((item) => item?.id === question.ticket && item.kind === KIND_TICKET);
  const answered = (item) =>
    isAnswered(item) || (!isOpen(item) && isPilotClose(item, item.resolution, item.resolvedBy));
  if (ticket?.yielding?.question === question.id && answered(question)) delete ticket.yielding; // an answer cancels a drain (never-stuck L6)
  if (!isPaused(ticket) || !sameRepo(ticket.repo, question.repo)) return undefined;
  const naming = (item) =>
    item === question || item?.id === pausedOn(ticket) || (isBlocking(item) && item.ticket === ticket.id && sameRepo(item.repo, ticket.repo));
  if (deck.items.some((item) => naming(item) && !answered(item))) return undefined;
  const stage = 'yellow';
  enterStage(deck, ticket, stage, 'head');
  delete ticket.paused;
  const text = `Resumed ${ticket.id}: every blocking item answered; it is at the head of ${stage}`;
  ticket.replies = [...messagesOf(ticket), deckLine(deck, text, new Date().toISOString())]; // tells the pilot (stuck-stash L3)
  return ticket;
}

/**
 * The stashes due by `now` (blocked-yellow-yields L2), pure over the caller's one snapshot: `yieldsDue` for each live
 * co-pilot's held ticket in `coPilots` (repo → ticket id), keyed by question id as `armOneShots` takes it.
 */
export function stashesDue(items, coPilots, now = Infinity) {
  const due = new Map();
  for (const held of Object.values(coPilots)) {
    const ticket = items.find((item) => item.id === held);
    for (const { question, ticket: key, at } of yieldsDue(items, ticket?.repo, held, now)) due.set(question, { key, at });
  }
  return due;
}

/** A due stash fires: the deck pauses `ticket` on `question`, `yieldTicket` checking the rule again. */
export function fireStash(question, ticket) {
  yieldTicket(ticket, question);
}
