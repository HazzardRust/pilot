/**
 * Whether a blocked step is posted as a blocking item (yellow-lane spec 7, L5, A1): a question
 * or walkthrough titled `Blocked:`, as gate-no-stall's `hooks/lib/blocked.js` writes it, that
 * names a ticket holds that ticket's gate2 only with `blocking: true`. Pure: the fields in, the gaps
 * out, so `postItem` refuses before it reads the store and never sets the flag itself.
 */

import { CLOSED_WITH, KIND_QUESTION, KIND_WALKTHROUGH, authorKind, isOpen, lastSaid, messagesOf } from './items.mjs';

const CHECKED = new Set([KIND_QUESTION, KIND_WALKTHROUGH]);
const GAP = 'a blocked step is a blocking item: post it with blocking: true';
const SKIP_ONLY = 'a blocked step recommends Skip it, the only default the deck takes for it';

/** The option a blocked step goes on without (blocking-bar spec 3, A4); equals `hooks/lib/blocked.js`'s `SKIP`, which is CommonJS. */
export const SKIP_IT = 'Skip it';

const isBlockedTitle = (title) => typeof title === 'string' && title.startsWith('Blocked:');

/**
 * The gaps in a post's fields, `[]` unless it is a ticketed `Blocked:` question or walkthrough not marked blocking, or
 * a ticketed `Blocked:` question recommending anything but `SKIP_IT` (blocking-bar spec 4, A4): the deck's default for
 * a blocked step can only ever be Skip it. One with no `recommended` has no default and waits on the user.
 */
export function blockedShapeGaps({ kind, title, ticket, blocking, recommended }) {
  if (!CHECKED.has(kind) || ticket === undefined || !isBlockedTitle(title)) return [];
  const gaps = blocking === true ? [] : [GAP];
  return kind === KIND_QUESTION && recommended !== undefined && recommended !== SKIP_IT ? [...gaps, SKIP_ONLY] : gaps;
}

/**
 * A blocked step as `hooks/lib/blocked.js` posts it (blocking-bar spec 3, L3): a question titled `Blocked:` naming a
 * ticket and recommending `SKIP_IT`. Never the title alone, so a blocking question that merely borrows the title keeps its wait.
 */
export const isBlockedStep = (item) =>
  item?.kind === KIND_QUESTION && isBlockedTitle(item.title) && item.ticket !== undefined && item.recommended === SKIP_IT;

/**
 * The blocked steps of `ticketId` the deck skipped on its own (blocking-bar spec 6, L5): closed with the deck's
 * `default: true` reply last, so one the user answered, even `SKIP_IT`, is not listed. `command` is the title after `Blocked:`.
 */
export const skippedSteps = (items, ticketId) => items
  .filter((item) => isBlockedStep(item) && item.ticket === ticketId && !isOpen(item)
    && item.resolvedBy === 'deck' && lastSaid(item)?.default === true)
  .map((item) => ({ id: item.id, command: item.title.slice('Blocked:'.length).trim() }));

/**
 * The prefixes of the pilot's close of a blocking question it no longer needs (blocking-close spec 1,
 * L2, ADR 0178): `Moot: <why>` when the answer stopped mattering, `Assumed: <what>` when it went ahead on one.
 */
export const PILOT_CLOSES = Object.freeze(['Moot:', 'Assumed:']);

/** The prefix a resolution claims a pilot close with, or undefined. */
export const pilotCloseClaimed = (resolution) =>
  typeof resolution === 'string' ? PILOT_CLOSES.find((prefix) => resolution.startsWith(prefix)) : undefined;

/**
 * Whether this close of a blocking item is the pilot's to make without the user (L1, L3): a question
 * marked blocking, never a proposal (a walkthrough, signoff or gate is a press), closed by the pilot as
 * stamped (an unstamped caller is not trusted with it), with a `PILOT_CLOSES` prefix and a reason. The
 * user's reopen of such a close leaves its `Closed with:` line in the thread (`reopenItem`), and that
 * line is the veto (spec 6, L4): from then on only the user's answer clears the question.
 */
export function isPilotClose(item, resolution, author) {
  const prefix = pilotCloseClaimed(resolution);
  return mayPilotClose(item)
    && typeof author === 'string' && authorKind(author) === 'pilot'
    && prefix !== undefined && resolution.slice(prefix.length).trim() !== '';
}

/** Whether the user reopened a pilot close of `item` (spec 6, L4): its `Closed with:` line is in the thread. */
export const isVetoed = (item) => messagesOf(item).some((message) => typeof message?.text === 'string'
  && PILOT_CLOSES.some((vetoed) => message.text.startsWith(`${CLOSED_WITH} ${vetoed}`)));

/** Whether `item` is one a pilot close may clear at all: a blocking question, never a proposal, the user has not vetoed. */
export const mayPilotClose = (item) =>
  item?.kind === KIND_QUESTION && item.blocking === true && item.proposal !== true && !isVetoed(item);
