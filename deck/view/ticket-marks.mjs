/**
 * What the Tickets list says beside its queues (self-right spec 9, A5, A7), read once for the page and for Rune: which
 * open tickets are being built with no signed plan, and one line per running self-right. Pure; the words of the line
 * are written here alone.
 */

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

/** A state is the pilot's free text, so any word but `planned` says the slice has started; no word says nothing. */
const isStarted = ({ state }) => String(state ?? '').trim() !== '' && phaseOf(state) !== 'planned';

/** The one line a running right shows, a red check by its name; a long problem is cut before the branch is. */
function lineOf({ cause: { check, text, branch } }) {
  const [before, after] = ['Self-right: fixing ', ` on ${branch}`];
  const [problem] = (check ?? text).toWellFormed().trim().split(/[\r\n]/);
  const room = Math.max(MIN_PROBLEM_CHARS, MAX_LINE_CHARS - before.length - after.length);
  return oneLine(before + oneLine(problem, room) + after, MAX_LINE_CHARS);
}

/**
 * Both facts for `repo`: `sizeOf(ticket)` is what an open ticket of its says for a size, null once its plan is signed.
 * `records` are its run records in store order, a ticket's last one its newest, and `rights` any repository's.
 */
export function ticketMarks(repo, { records, rights }) {
  const isBuilt = (ticket) => (records.findLast((record) => record?.ticket === ticket.id)?.slices ?? []).some(isStarted);
  return {
    sizeOf: (ticket) => (ticket.plan ? null : stateOf(ticket) === 'small' ? `no plan, up to ${SMALL.lines} lines` : isBuilt(ticket) ? NO_SIGNED_PLAN : SIZED_AT_GATE_1),
    running: rights
      .filter((right) => right.state !== 'ended' && sameRepo(right.repo, repo))
      .map((right) => ({ id: right.id, line: lineOf(right) })),
  };
}
