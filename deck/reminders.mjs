/**
 * Reminders (system-reminders L1-L8, ADR 0329): a deck thread that says what to check later, why and when. Only a
 * finished ticket makes one: the `Follow-up:` line its signed gate2 carried, and the round, which counts six finished
 * tickets. `tickReminders`, the daemon's 60-second pass, tells the pilot when one comes due; the pilot decides who checks.
 */

import { EVENT } from '../hooks/lib/deck-events.js';
import { pauseOf } from './deck-pause.mjs';
import { KIND_GATE2, KIND_REMINDER, SIGN_OFF, chosenOf, isOpen, repoKey, sameRepo } from './items.mjs';
import { MAX_FOLLOW_UP_DAYS, MAX_FOLLOW_UP_TICKETS, ROUND_TICKETS } from './items-bounds.mjs';
import { oneLine } from './one-line.mjs';
import { newItemId, readDeck, writeDeck } from './store-core.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { deckLine } from './store-stage.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A line that means to be a follow-up, however it is dressed, so a misspelt one is refused and not lost. */
const FOLLOW_UP_LIKE = /^[ \t]*(?:[-*>][ \t]+)?[*_]*follow-up[*_]*[ \t]*:.*$/gim;
const FOLLOW_UP = /^Follow-up: (?:in (\d+) days?|after (\d+) tickets?): (\S.*?), because (\S.*)$/;
const FORM =
  `a follow-up is one line, "Follow-up: in <1-${MAX_FOLLOW_UP_DAYS}> days: <what>, because <why>" ` +
  `or "Follow-up: after <1-${MAX_FOLLOW_UP_TICKETS}> tickets: <what>, because <why>"`;

const followUpLines = (body) => String(body ?? '').match(FOLLOW_UP_LIKE) ?? [];

/** One line as `{ what, why, when }`, or null when it is not in the accepted form or its number is out of bounds. */
function followUpOf(line) {
  const [, days, tickets, what, why] = FOLLOW_UP.exec(line.trim()) ?? [];
  if (what === undefined) return null;
  const [count, most] = days === undefined ? [Number(tickets), MAX_FOLLOW_UP_TICKETS] : [Number(days), MAX_FOLLOW_UP_DAYS];
  if (count < 1 || count > most) return null;
  return { what, why, when: days === undefined ? { tickets: count } : { days: count } };
}

/** What a gate2's body gets wrong about its follow-up, for the post to refuse (spec 1, 2); none with no such line. */
export function followUpGaps(body) {
  const lines = followUpLines(body);
  if (lines.length > 1) return [`a gate2 carries at most one follow-up, not ${lines.length}; ${FORM}`];
  return lines.every(followUpOf) ? [] : [FORM];
}

/** A new open reminder on the deck in hand, `at` the time its days count from. */
function addReminder(deck, repo, at, fields) {
  const item = { id: newItemId(), kind: KIND_REMINDER, repo, finished: [], owner: 'pilot', postedAt: at, replies: [], ...fields };
  deck.items.push(item);
  return item;
}

const waitingIn = (items, repo) => items.filter((item) => item?.kind === KIND_REMINDER && isOpen(item) && !item.dueAt && sameRepo(item.repo, repo));

/** Whether a reminder counts tickets and has room for one more. */
const isCounting = ({ when, finished }) => when.tickets !== undefined && finished.length < when.tickets;

/** A ticket as a reminder's text names it, on one line: an agent reads that text, and a break could pass for a line of its brief. */
const nameOf = ({ title, id }) => `${oneLine(title)} (${id})`;

const ROUND_TITLE = `Check whether the last ${ROUND_TICKETS} finished tickets broke something`;

/** One more ticket on each follow-up that counts, and on the one round counting, started here when there is none. */
function countOn(deck, ticket, at) {
  const counting = waitingIn(deck.items, ticket.repo).filter(isCounting);
  for (const item of counting.filter((each) => !each.round)) item.finished.push(ticket.id);
  const round = counting.find((each) => each.round) ?? addReminder(deck, ticket.repo, at, {
    title: ROUND_TITLE,
    body: 'A finished ticket can break something that is noticed only much later. The finished tickets so far:\n',
    when: { tickets: ROUND_TICKETS },
    round: true,
  });
  round.finished.push(ticket.id);
  round.body += `\n- ${nameOf(ticket)}`;
}

/** The follow-up on `ticket`'s newest gate2, when the user signed it and it landed; `since` is when the ticket last finished. */
function signedFollowUp(deck, ticket, since) {
  const gate2 = deck.items.findLast((item) => item?.kind === KIND_GATE2 && item.ticket === ticket.id);
  // `chosenOf` reads an open thread, and a landed gate2 is closed; one from before the last finish already had its say.
  if (gate2?.landing?.state !== 'landed' || chosenOf({ ...gate2, resolvedAt: undefined }) !== SIGN_OFF || gate2.postedAt <= since) return null;
  const [line] = followUpLines(gate2.body);
  const followUp = line === undefined ? null : followUpOf(line);
  return followUp && { ...followUp, gate2: gate2.id };
}

/**
 * `ticket` finished: `report` closes it, in the caller's write. It counts once however often it finishes (E4), and before
 * its own follow-up is made, so that one never counts it.
 */
export function ticketFinished(deck, ticket, report) {
  const since = ticket.finishedAt;
  ticket.finishedAt = report.postedAt;
  if (since === undefined) countOn(deck, ticket, report.postedAt);
  const followUp = signedFollowUp(deck, ticket, since);
  if (!followUp) return;
  const { what, why, when, gate2 } = followUp;
  addReminder(deck, ticket.repo, report.postedAt, {
    title: what,
    body: `Why: ${why}\n\nFrom: ${nameOf(ticket)}, signed off in ${gate2}.`,
    when,
  });
}

const hasCome = ({ when, finished, postedAt }, now) =>
  when.days === undefined ? finished.length >= when.tickets : now >= Date.parse(postedAt) + when.days * DAY_MS;

/** The reminders that come due at `now`: in each repository the first whose point has come, unless one there is due already. */
function newlyDue(items, now) {
  const open = items.filter((item) => item?.kind === KIND_REMINDER && isOpen(item));
  const held = new Set(open.filter((item) => item.dueAt).map((item) => repoKey(item.repo)));
  return open.filter((item) => {
    const key = repoKey(item.repo);
    if (held.has(key) || !hasCome(item, now)) return false;
    held.add(key);
    return true;
  });
}

/** How far a scratch deck's clock runs ahead (A7): `PILOT_REMINDER_DAYS_AHEAD`, which the user's own deck ignores. */
function aheadMs(scratch) {
  const days = scratch ? Number(process.env.PILOT_REMINDER_DAYS_AHEAD) : 0;
  return Number.isFinite(days) && days > 0 ? days * DAY_MS : 0;
}

/**
 * One pass (spec 6, 7): at most one newly due reminder per repository, each with one line that wakes the pilot, in one
 * write; `dueAt` is stored with it, so no later pass or start says it again. A paused deck gives none.
 */
export function tickReminders({ now = Date.now(), scratch = false, announce = () => {} } = {}) {
  const at = now + aheadMs(scratch);
  const seen = deckSnapshot();
  if (pauseOf(seen) !== null || newlyDue(seen.items, at).length === 0) return;
  const deck = readDeck();
  for (const item of newlyDue(deck.items, at)) {
    item.dueAt = new Date(at).toISOString();
    const named = item.round ? `: ${item.finished.join(', ')}` : '';
    item.replies.push(deckLine(deck, EVENT.reminderDue, `Reminder due: ${item.title}${named}`, new Date().toISOString()));
  }
  writeDeck(deck);
  announce('reminder');
}

function whenWords({ when, finished, postedAt, dueAt }) {
  if (dueAt) return 'due now';
  if (when.days === undefined) return `after ${when.tickets} finished ticket${when.tickets === 1 ? '' : 's'}, ${finished.length} so far`;
  const date = new Date(Date.parse(postedAt) + when.days * DAY_MS);
  return `on ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
}

/** `repo`'s open reminders as both decks list them (spec 5), oldest first. */
export function remindersView(items, repo) {
  return items
    .filter((item) => item?.kind === KIND_REMINDER && isOpen(item) && sameRepo(item.repo, repo))
    .map((item) => ({ id: item.id, title: item.title, when: whenWords(item) }));
}
