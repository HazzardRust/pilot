/**
 * What the Tickets list says beside its queues (self-right spec 9, A5, A7), read once for the page and for Rune: which
 * open tickets are being built with no signed plan, and one line per running self-right, under one for the usage limit
 * while the deck's agents wait for it. Pure; the words of the lines are written here alone.
 */

import { localStamp } from '../archive-time.mjs';
import { sameRepo, stateOf } from '../items.mjs';
import { oneLine } from '../one-line.mjs';
import { SMALL } from '../small.mjs';
import { phaseOf } from '../status.mjs';

/** What a ticket's row says in place of a slice count before its plan is signed (edge-cases-in-plans E12, E15), and once it is built all the same. */
export const SIZED_AT_GATE_1 = 'sized at Gate 1';
const NO_SIGNED_PLAN = 'no signed plan';

const MAX_LINE_CHARS = 100;
/** What a long branch name leaves of the problem's words. */
const MIN_PROBLEM_CHARS = 20;
/** The wait's line, longer: it quotes Claude, whose words end on when the limit resets. */
const MAX_LIMIT_CHARS = 160;

/** A state is the pilot's free text, so any word but `planned` says the slice has started; no word says nothing. */
const isStarted = ({ state }) => String(state ?? '').trim() !== '' && phaseOf(state) !== 'planned';

/** The one line a running right shows, a red check by its name; a long problem is cut before the branch is. */
function lineOf({ cause: { check, text, branch } }) {
  const [before, after] = ['Self-right: fixing ', ` on ${branch}`];
  const [problem] = (check ?? text).toWellFormed().trim().split(/[\r\n]/);
  const room = Math.max(MIN_PROBLEM_CHARS, MAX_LINE_CHARS - before.length - after.length);
  return oneLine(before + oneLine(problem, room) + after, MAX_LINE_CHARS);
}

/** The one line for the usage limit's wait (usage-limit-wait spec 6): the time of the next try first, so a long word of Claude's never cuts it off. */
function limitLine({ retryAt, words }) {
  const at = localStamp(new Date(retryAt).toISOString()).slice(-'00:00'.length);
  return oneLine(`Waiting for the usage limit, next try at ${at}${words === '' ? '' : `: ${words}`}`, MAX_LIMIT_CHARS);
}

/**
 * Both facts for `repo`: `sizeOf(ticket)` is what an open ticket of its says for a size, null once its plan is signed.
 * `records` are its run records in store order, a ticket's last one its newest, and `rights` any repository's. `limit` is
 * the wait every agent of the deck is in, or null (`limitHold`), so its line is in every repository's list, above the rest.
 */
export function ticketMarks(repo, { records, rights, limit }) {
  const isBuilt = (ticket) => (records.findLast((record) => record?.ticket === ticket.id)?.slices ?? []).some(isStarted);
  return {
    sizeOf: (ticket) => (ticket.plan ? null : stateOf(ticket) === 'small' ? `no plan, up to ${SMALL.lines} lines` : isBuilt(ticket) ? NO_SIGNED_PLAN : SIZED_AT_GATE_1),
    running: [
      ...(limit ? [{ id: 'usage-limit', line: limitLine(limit) }] : []),
      ...rights
        .filter((right) => right.state !== 'ended' && sameRepo(right.repo, repo))
        .map((right) => ({ id: right.id, line: lineOf(right) })),
    ],
  };
}
