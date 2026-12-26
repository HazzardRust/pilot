/**
 * The chain step (run-chaining spec 3, L3-L5): when a run finishes cleanly and a
 * ticket is open in its directory, the daemon hands the head ticket to the session
 * after it. One deep function, so the rule is got right or wrong in one place.
 *
 * The hand-off carries the ticket's spec as its body, and the ticket is taken live in the
 * same tick (L4, as ticket-states L16 amends it: taken, not resolved; it stays open
 * until its run closes it): a ticket is started exactly once, and a `/clear` that never came
 * leaves the spec in an open hand-off rather than nowhere. The hand-off mod types the
 * `/clear`; `hooks/session-handoff.js` gives the fresh session the next-run frame
 * and resolves the hand-off. Store calls are synchronous and the daemon is one
 * process, so nothing can land between the checks and the writes.
 */

import { CLOSED, CLOSED_WITH, KIND_HANDOFF, REOPENED, isChainHandoff, isOpen, nextTicketOf, repoKey } from './items.mjs';
import { pauseOf } from './deck-pause.mjs';
import { laneOf } from './lanes.mjs';
import { postedStep } from './posted-step.mjs';
import { FINISHED_CLEAN } from './runs.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { readDeck } from './store-core.mjs';
import { takeTickets } from './store-tickets.mjs';
import { DeckRefusal, MAX_TEXT_BYTES, deckLanes, listItems, noteLaneFilled, postItem, recordFor, takeTicket } from './store.mjs';
import { pastAdvisoryFor } from './usage.mjs';

/** A reply somebody said, as against the deck's own close and reopen markers (items.mjs). */
const isComment = ({ text }) => text !== CLOSED && text !== REOPENED && !text.startsWith(CLOSED_WITH);

const COMMENTS_HEADER = '\n\n## Comments on this ticket\n\n';

/** The stage lanes in the order the chain fills them (three-lanes A4). */
const STAGE_LANES = ['concluding', 'planning'];

/**
 * The ticket's body, then its comments in the order they were said, each labelled by
 * who said it (spec 9, L4), so the chained session starts from everything the ticket
 * gathered. A ticket nobody commented on hands over its body byte for byte.
 *
 * The body plus its comments can pass the store's MAX_TEXT_BYTES, and `postItem`
 * would then refuse it before the ticket is taken, blocking the whole queue behind
 * it (F1). So comments are added in order only while the whole hand-off, including
 * a closing pointer line, stays at or under that limit; whatever does not fit is
 * left for the ticket itself. `tail`, the line naming the other tickets taken with it
 * (three-lanes A4), ends every hand-off that has room for it and is budgeted first.
 */
function handoffBody(ticket, tail = '') {
  const { body } = ticket;
  const fits = (text) => Buffer.byteLength(text, 'utf8') <= MAX_TEXT_BYTES;
  const comments = (ticket.replies ?? []).filter(isComment);
  if (comments.length === 0) return fits(`${body}${tail}`) ? `${body}${tail}` : body;

  const said = comments.map((reply) => `**${reply.author ?? reply.from}** (${reply.repliedAt}): ${reply.text}`);
  const full = `${body}${COMMENTS_HEADER}${said.join('\n\n')}${tail}`;
  if (fits(full)) return full;

  const closing = `Further comments are on ${ticket.id}.`;
  const included = [];
  for (const line of said) {
    if (!fits(`${body}${COMMENTS_HEADER}${[...included, line].join('\n\n')}\n\n${closing}${tail}`)) break;
    included.push(line);
  }
  if (included.length > 0) return `${body}${COMMENTS_HEADER}${included.join('\n\n')}\n\n${closing}${tail}`;
  // Even the closing line alone can pass the limit when the body itself is stored
  // right up against it (the store's own bound on `body`, not this function's to
  // relax): fall back to the body untouched, which is already known to fit.
  return [`${body}\n\n${closing}${tail}`, `${body}\n\n${closing}`].find(fits) ?? body;
}

/**
 * Take the head of each of this directory's empty stage lanes and post one chain hand-off naming them, or say why
 * not; `taken` lists every ticket taken, in the order taken.
 * Only a clean finish chains (L3): `needed` does not (overview-one-ticket L18, A4), since the pilot takes
 * the next ticket itself and a chain too would `/clear` it mid-start; abandoned, stopped or crashed never
 * does (spec 5), and no run finishes `blocked` (L19).
 * A session's start chains nothing (handoff-mod L12): it only releases the directory's co-pilot, `POST /api/started`.
 * `pastMark` reads the context guard's own advisory mark for `repo`, on the finishing run's `session` entry when
 * known, else its runs' sessions (spec 1b, S6); tests inject it.
 */
export function chainNext(repo, { pastMark = pastAdvisoryFor, session } = {}) {
  // `recordFor` throws its own refusal, worded for `GET /api/record` (QA F5); worded here for the chain instead.
  if (typeof repo !== 'string' || repo.trim() === '') {
    throw new DeckRefusal('repo must be the path of the repository whose next ticket should chain');
  }
  // The user's pause stops the deck's own takes too (deck-message-events A15); after Resume the lane line names the head.
  if (pauseOf(deckSnapshot()) !== null) return { handoff: null, reason: 'deck paused' };
  if (recordFor(repo)?.finished !== FINISHED_CLEAN) return { handoff: null, reason: 'not finished cleanly' };
  const items = listItems();
  if (!['red', 'green'].some((state) => nextTicketOf(items, repo, state))) return { handoff: null, reason: 'no ticket' };
  if (items.some((item) => isChainHandoff(item, repo) && isOpen(item))) return { handoff: null, reason: 'hand-off open' };
  // Each stage lane is filled from its own head, concluding first (three-lanes spec 7, A4); a lane whose ticket is
  // live has not put it down (ticket-states L9), so only a `queued` lane, one with no live ticket, is filled.
  // Mid-switch a lane's take is refused (ticket-state-accents spec 14): the pilot's own take of `to` ends it first.
  // The other lane is no bar (three-lanes L4).
  const switching = deckLanes().switches[repoKey(repo)];
  const lanes = STAGE_LANES.map((lane) => laneOf(items, repo, lane, { switching }));
  const heads = lanes.filter(({ state }) => state === 'queued').map(({ next }) => next);
  if (heads.length === 0) return { handoff: null, reason: lanes.some(({ state }) => state === 'switching') ? 'switch pending' : 'ticket live' };
  const taken = heads.map(({ id }) => id);
  // Under the guard's advisory mark the finishing session has room for the heads, so they are taken in place and
  // nothing is posted for the mod to /clear on (handoff-over-mark L1, ADR 0117). Only `false` is under:
  // no reading hands off as before (L9).
  if (pastMark(repo, session) === false) return { handoff: null, reason: 'under the mark', taken: fillLanes(repo) };

  // One hand-off (A4): the first head's spec, naming every other ticket it took. A body with no room left to name
  // them takes the first head alone, and the rest stay queued rather than live and unnamed.
  const [head, ...also] = heads;
  const named = also.length ? `\n\nAlso taken live for this run: ${also.map(({ id }) => id).join(', ')}.` : '';
  const body = handoffBody(head, named);
  const handed = body.endsWith(named) ? taken : [head.id];
  const others = handed.slice(1);
  const handoff = postItem({ kind: KIND_HANDOFF, repo, title: `Next run: ${head.title}`, body, next: head.id, also: others.length ? others : undefined });
  // The chain's hand-off is traced as a posted one is (handoff-rate spec 7).
  postedStep(handoff, { session });
  for (const id of handed) takeTicket(id);
  return { handoff, taken: handed };
}

/**
 * Take the head of each of this directory's queued stage lanes in place, concluding first, and post nothing
 * (gate2-frees-lane spec 1, L2): the Sign off press and `chainNext` under the mark share it. A held or switching lane
 * is left alone, a refused take is logged and stops no other lane, and a paused deck takes nothing. The takes and the
 * line on the press's `gate2Id` that names them are one write. Answers the ids taken, in the order taken.
 */
export function fillLanes(repo, gate2Id) {
  const deck = readDeck(); // its own copy: the takes are written on it
  if (pauseOf(deck) !== null) return [];
  const { items } = deck;
  const switching = deck.switches?.[repoKey(repo)];
  const heads = STAGE_LANES.map((lane) => laneOf(items, repo, lane, { switching }))
    .filter(({ state }) => state === 'queued')
    .map(({ next }) => next.id);
  if (heads.length === 0) return [];
  const { taken, refused } = takeTickets(deck, heads, gate2Id && ((ids) => noteLaneFilled(gate2Id, ids, deck)));
  for (const err of refused) console.error(`[deck] ${gate2Id ? `the press on ${gate2Id}` : repo} filled no lane:`, err);
  return taken;
}

/**
 * Whether a resolved chain hand-off posted at or after this finish has superseded
 * it (L5): the session `/clear` made is the same run, and the finish is not its own.
 */
export function isSuperseded(record, items, repo) {
  const saidAt = record?.finishedAt ?? record?.updatedAt;
  if (typeof saidAt !== 'string') return false;
  return items.some((item) => isChainHandoff(item, repo) && !isOpen(item) && item.postedAt >= saidAt);
}
