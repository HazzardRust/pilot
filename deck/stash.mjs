/**
 * The stash seam (stuck-stash §3 Seams; L1, L3, L4, A4): when the deck stashes a stuck ticket on an unanswered blocking
 * item, and the answer that brings it back. `stashesDue` is pure over one snapshot; `fireStash` writes on a timer, a
 * yellow ticket through the co-pilot's drain (`yieldTicket`), a red or green one through `stashTicket`; `resumeIn` is
 * pure on the deck in hand, so it rides `addReply`'s one write.
 */

import { EVENT } from '../hooks/lib/deck-events.js';
import {
  KIND_QUESTION, KIND_TICKET, KIND_WALKTHROUGH, isAnswered, isBlocking, isLanding, isOpen, isPaused, messagesOf, pausedOn,
  stateOf, ticketQueueOf,
} from './items.mjs';
import { YIELD_MS, yieldsDue } from './lanes.mjs';
import { sameRepo } from './runs.mjs';
import { isPilotClose } from './blocked-shape.mjs';
import { DeckRefusal, readDeck, touchRuns, writeDeck } from './store-core.mjs';
import { defaultable } from './store-defaults.mjs';
import { deckLine, enterStage } from './store-stage.mjs';
import { yieldTicket } from './store-tickets.mjs';

/**
 * The stage a resume returns a ticket to (L1): a stash, whose `paused.resume` names a stage, returns to the stage the
 * ticket stands in now, which is that one unless it moved while stashed (a gate1 signed); a yield, whose `paused` has
 * no `resume` or an unknown one, returns to yellow, since its release left it green.
 */
const resumeOf = (ticket) => (['red', 'green', 'yellow'].includes(ticket.paused?.resume) ? stateOf(ticket) : 'yellow');

/** `ticket` goes before the first ticket of `stage` in its repository, turning `stage` first if it is elsewhere. */
function toHead(deck, ticket, stage) {
  if (stateOf(ticket) !== stage) return enterStage(deck, ticket, stage, 'head');
  const head = ticketQueueOf(deck.items, ticket.repo, stage)[0];
  if (head === ticket) return;
  deck.items.splice(deck.items.indexOf(ticket), 1);
  deck.items.splice(deck.items.indexOf(head), 0, ticket);
}

/**
 * The user's answer resumes a paused ticket (blocked-yellow-yields spec 3; §2, A3), pure on the deck in hand, so it is
 * part of `addReply`'s one write: once the question or walkthrough (never-stuck spec 8) naming the ticket, the item that paused it, open or closed, and
 * every other open blocking item naming it carry a message from the user (or, for a question, the pilot's close, blocking-close spec 2), the ticket loses
 * `paused` and moves before its repository's first ticket of `paused.resume` (stuck-stash spec 3, L1; absent, yellow), and its thread gets one
 * `Resumed <id>` deck line for the pilot's wait, in the same write (L3). Returns the ticket, or undefined when nothing resumed.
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
  const stage = resumeOf(ticket);
  toHead(deck, ticket, stage);
  delete ticket.paused;
  const text = `Resumed ${ticket.id}: every blocking item answered; it is at the head of ${stage}`;
  ticket.replies = [...messagesOf(ticket), deckLine(deck, EVENT.resumed, text, new Date().toISOString())]; // tells the pilot (stuck-stash L3)
  return ticket;
}

/**
 * The red and green stashes due by `now` (stuck-stash spec 1), pure: each repository's live red or green ticket, not
 * paused and not landing, on each open blocking question or walkthrough naming it with no message from the user and no
 * default, `YIELD_MS` past its `postedAt`. Each is `{ ticket, question, at }`, as `yieldsDue` gives a yellow one.
 */
function redGreenDue(items, now) {
  const stuck = items.filter((item) => item?.kind === KIND_TICKET && item.live === true && isOpen(item) && ['red', 'green'].includes(stateOf(item))
    && !isPaused(item) && !isLanding(item, items));
  return stuck.flatMap((ticket) => items
    .filter((item) => isBlocking(item) && item.ticket === ticket.id && sameRepo(item.repo, ticket.repo) && !isAnswered(item) && !defaultable(item))
    .map((item) => ({ ticket: ticket.id, question: item.id, at: Date.parse(item.postedAt) + YIELD_MS }))
    .filter(({ at }) => at <= now));
}

/**
 * The stashes due by `now` (blocked-yellow-yields L2; stuck-stash spec 1), pure over the caller's one snapshot: `yieldsDue`
 * for each live co-pilot's held ticket in `coPilots` (repo → ticket id), and every live red or green ticket's, keyed by
 * question id as `armOneShots` takes it.
 */
export function stashesDue(items, coPilots, now = Infinity) {
  const due = new Map();
  for (const held of Object.values(coPilots)) {
    const ticket = items.find((item) => item.id === held);
    for (const { question, ticket: key, at } of yieldsDue(items, ticket?.repo, held, now)) due.set(question, { key, at });
  }
  for (const { question, ticket: key, at } of redGreenDue(items, now)) due.set(question, { key, at });
  return due;
}

/**
 * The deck's red or green stash (stuck-stash spec 1; L1, A4), one write: `paused = { question, at, resume }` with the
 * ticket's own stage, `live` deleted so its lane takes the next, and one `Stashed <id>` deck line on the question, which
 * gets no resolution. No drain: the stashed architect or QA keeps its wait and takes the answer. Refused unless the
 * rule still names this ticket and question now. Returns the ticket.
 */
export function stashTicket(id, questionId) {
  const deck = readDeck();
  const now = Date.now();
  if (!redGreenDue(deck.items, now).some((due) => due.ticket === id && due.question === questionId)) {
    throw new DeckRefusal(`no stash of ${id} on ${questionId} is due: it must be live red or green, and the item must block it unanswered ${YIELD_MS / 60_000} min`);
  }
  const ticket = deck.items.find((item) => item.id === id);
  const at = new Date(now).toISOString();
  ticket.paused = { question: questionId, at, resume: stateOf(ticket) };
  delete ticket.live;
  const question = deck.items.find((item) => item.id === questionId);
  const text = `Stashed ${id}: ${questionId} unanswered ${YIELD_MS / 60_000} min; its lane is free`;
  question.replies = [...messagesOf(question), deckLine(deck, EVENT.stashed, text, at)];
  touchRuns(deck, ticket.repo);
  writeDeck(deck);
  return ticket;
}

/** A due stash fires: a yellow ticket yields to its co-pilot's drain, any other stashes; each write checks the rule again. */
export function fireStash(question, ticket) {
  const stage = stateOf(readDeck().items.find((item) => item.id === ticket) ?? {});
  if (stage === 'yellow') yieldTicket(ticket, question);
  else stashTicket(ticket, question);
}
