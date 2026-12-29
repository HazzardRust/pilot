/**
 * Which tickets wait on the user, and on which step (waiting-on-you L1): the one rule the Tickets tabs, the cards, the
 * lanes and the message about a stop read. Pure over the deck's items; nothing here is stored but `startsAfter`, which
 * `setAfter` writes.
 */

import { itemNamed, namingIn, ticketNamed, ticketsIn } from './item-index.mjs';
import {
  GATED_KINDS, KIND_GATE1, KIND_GATE2, KIND_QUESTION, KIND_SIGNOFF, KIND_TICKET, KIND_WALKTHROUGH, SIGN_OFF, chosenOf, isOpen,
  lastSaid, messagesOf, sameRepo, ticketQueueOf, unansweredBlockers,
} from './items.mjs';
import { defaultable } from './store-defaults.mjs';

/** The kinds the user answers, each by the word its mark says. A `steps` thread is none of them (A3). */
const NEEDS = { [KIND_WALKTHROUGH]: 'walkthrough', [KIND_GATE1]: 'plan', [KIND_GATE2]: 'Sign off', [KIND_SIGNOFF]: 'Sign off', [KIND_QUESTION]: 'question' };

/** How old a stop is before the deck says so (A10). */
const STOP_MS = 20 * 60_000;
/** The title that marks the deck's message about a stop. */
export const STOP_TITLE = 'Building has stopped until you answer';

/** What the agents and the user said on `item`: a deck line, such as a stash, changes nobody's turn. */
const spoken = (item) => messagesOf(item).filter((message) => message?.from !== 'deck');

const isSigned = (item) => GATED_KINDS.includes(item.kind) && chosenOf(item) === SIGN_OFF;

/** Whether `item` is the user's to answer now (A1): open, no timer closes it, not signed, the last word an agent's and no promise. */
function isUserStep(item) {
  if (!Object.hasOwn(NEEDS, item?.kind ?? '') || !isOpen(item) || defaultable(item) || isSigned(item)) return false;
  const last = lastSaid({ replies: spoken(item) });
  return last === undefined || (last.from !== 'user' && last.promise !== true);
}

const timeOf = (stamp) => Date.parse(stamp) || 0;
const byAge = (a, b) => timeOf(a.postedAt) - timeOf(b.postedAt);

/** The ticket `id` names, or the one it was merged into, through any number of merges; undefined for one the deck lost (A9). */
export function hostOf(id, items) {
  const seen = new Set();
  let ticket = ticketNamed(items, id);
  while (ticket?.mergedInto !== undefined && !seen.has(ticket.id)) {
    seen.add(ticket.id);
    ticket = ticketNamed(items, ticket.mergedInto);
  }
  return ticket;
}

/** `ticket`'s own user steps, those on a ticket merged into it among them, oldest first. */
function stepsOf(ticket, items) {
  const merged = ticketsIn(items).filter((each) => each?.mergedInto !== undefined && hostOf(each.id, items)?.id === ticket.id);
  return [ticket, ...merged].flatMap(({ id }) => namingIn(items, id).filter((item) => item?.ticket === id && isUserStep(item))).sort(byAge);
}

const isLanded = (ticket, items) =>
  namingIn(items, ticket.id).some((item) => item?.kind === KIND_GATE2 && item.ticket === ticket.id && item.landing?.state === 'landed');

/** The tickets `ticket` starts after that have neither landed nor closed (L4), a merged one read as its host. */
function aheadOf(ticket, items) {
  const listed = Array.isArray(ticket?.startsAfter) ? ticket.startsAfter : [];
  const hosts = new Set(listed.map((id) => hostOf(id, items)));
  return [...hosts].filter((host) => host !== undefined && host.id !== ticket.id && isOpen(host) && !isLanded(host, items));
}

/** The ids `ticket` starts after that have neither landed nor closed: what holds its build. */
export const heldBy = (ticket, items) => aheadOf(ticket, items).map((host) => host.id);

/** Every ticket `ticket` waits behind, through any chain, never itself; a circle a merge closed ends where it began (L5). */
export function chainOf(ticket, items) {
  const chain = new Set([ticket]);
  for (const each of chain) for (const host of aheadOf(each, items)) chain.add(host);
  chain.delete(ticket);
  return [...chain];
}

const stepOf = (item) => ({ id: item.id, needs: NEEDS[item.kind] });

/** The thread that `ticket` waits on: its own oldest step, else the oldest of the tickets it waits behind. */
function waitingItemOf(ticket, items) {
  return stepsOf(ticket, items)[0] ?? chainOf(ticket, items).flatMap((each) => stepsOf(each, items)).sort(byAge)[0];
}

/** What `ticket` waits on: the user's step or null, the tickets it starts after, and whether the step is its `own`. */
export function waitOf(ticket, items) {
  const item = waitingItemOf(ticket, items);
  return {
    step: item ? stepOf(item) : null,
    after: aheadOf(ticket, items).map(({ id, title }) => ({ id, title })),
    own: item !== undefined && hostOf(item.ticket, items)?.id === ticket.id,
  };
}

const openTicketsOf = (items) => ticketsIn(items).filter((item) => item?.kind === KIND_TICKET && isOpen(item));

/** How many open tickets of `repo` wait on the user themselves; one held only through another is not counted. */
export const waitingCount = (items, repo) =>
  openTicketsOf(items).filter((ticket) => sameRepo(ticket.repo, repo) && stepsOf(ticket, items).length > 0).length;

/** How many other tickets wait for `item`, a step of the user's, through any chain. */
export function holdsUp(item, items) {
  if (!item?.ticket || !isUserStep(item)) return 0;
  const held = hostOf(item.ticket, items)?.id;
  return openTicketsOf(items).filter((ticket) => chainOf(ticket, items).some((each) => each.id === held)).length;
}

/** The mark's words, or '' with no step. */
export const markWords = ({ step }) => (step ? `waiting on you: ${step.needs}` : '');

/** The card's words, or '' when `item` holds up nothing. */
export function holdsUpWords(item, items) {
  const count = holdsUp(item, items);
  return count > 0 ? `holds up ${count} ticket${count === 1 ? '' : 's'}` : '';
}

/**
 * Why the co-pilot lane skips a queued yellow ticket (never-stuck spec 9, 19), or null for a runnable one: `draining`
 * while it yields, `blocked on` its first unanswered blocking item (named before an orphan's reason, paused-no-successor
 * L3), `after` the first ticket it starts after that has not landed, else `orphaned` once a co-pilot was granted on its
 * plan and none holds it (a `'legacy'` stamp cannot say so). Ids and fixed words only: the hook echoes this verbatim.
 */
export function skipReasonOf(items, ticket) {
  if (ticket.yielding) return 'draining';
  const [blocker] = unansweredBlockers(items, ticket.id);
  if (blocker) return `blocked on ${blocker}`;
  const [ahead] = heldBy(ticket, items);
  if (ahead) return `after ${ahead}`;
  const grantedAt = ticket.plan?.grantedAt;
  return typeof grantedAt === 'string' && grantedAt !== 'legacy' ? 'orphaned' : null;
}

/** When `ticket` began to wait on `item`: its last word, or the Sign off that queued the ticket when that came later. */
function waitingSince(ticket, item, items) {
  const said = lastSaid({ replies: spoken(item) })?.repliedAt ?? item.postedAt;
  return Math.max(timeOf(said), timeOf(itemNamed(items, ticket.plan?.gate1)?.resolvedAt));
}

/**
 * The message owed about `repo`'s stop, or null: no co-pilot builds, and every queued yellow ticket is held and waits on
 * the user. `coPilot` is the stored entry `{ ticket, live, at }`, `at` its last grant or release, or null. `at` is
 * `STOP_MS` into the stop, `step` the thread with the fewest listed steps, then the one that frees the most tickets (A2).
 * One message per stop: none once one was posted since `coPilot.at`, closed or not.
 */
export function stopDue(items, repo, { coPilot = null, paused = false } = {}) {
  const queue = ticketQueueOf(items, repo, 'yellow');
  if (paused || coPilot?.live === true || queue.length === 0) return null;
  if (items.some((item) => isStopMessage(item, repo) && tellsStop(item, coPilot))) return null;
  const waits = queue.map((ticket) => {
    const reason = skipReasonOf(items, ticket);
    // One the lane can start, one that drains and one owed a successor all wait on an agent.
    const isAgents = reason === null || reason === 'draining' || (reason === 'orphaned' && ticket.id === coPilot?.ticket);
    return { ticket, item: isAgents ? undefined : waitingItemOf(ticket, items) };
  });
  if (waits.some(({ item }) => item === undefined)) return null;
  const listed = (item) => (Array.isArray(item.screens) ? item.screens.length : 0);
  const [quickest] = waits.map(({ item }) => item).sort((a, b) => listed(a) - listed(b) || holdsUp(b, items) - holdsUp(a, items) || byAge(a, b));
  return {
    at: Math.max(timeOf(coPilot?.at), ...waits.map(({ ticket, item }) => waitingSince(ticket, item, items))) + STOP_MS,
    step: stepOf(quickest),
    tickets: queue.map((ticket) => ticket.id),
  };
}

/** Whether `item` is the deck's message about a stop in `repo`. */
export const isStopMessage = (item, repo) => item?.kind === KIND_QUESTION && item.title === STOP_TITLE && item.ticket === undefined && sameRepo(item.repo, repo);

/** Whether `message` was posted in the stop that lasts now: since `coPilot`'s last grant or release, if there was one. */
export const tellsStop = (message, coPilot) => timeOf(message.postedAt) >= timeOf(coPilot?.at);
