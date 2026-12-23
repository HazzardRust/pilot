/**
 * What the Tickets list says beside its queues (self-right spec 9, A5, A7), read once for the page and for Rune: which
 * open tickets are being built with no signed plan, and one line per running self-right. Pure; the words of the line
 * are written here alone.
 */

import { KIND_TICKET, isOpen, sameRepo } from '../items.mjs';
import { oneLine } from '../one-line.mjs';
import { phaseOf } from '../status.mjs';

const MAX_LINE_CHARS = 100;
/** What a long branch name leaves of the problem's words. */
const MIN_PROBLEM_CHARS = 20;

/** A state is the pilot's free text, so any word but `planned` says the slice has started; no word says nothing. */
const isStarted = ({ state }) => String(state ?? '').trim() !== '' && phaseOf(state) !== 'planned';

/** `text` in at most `max` characters, never cut inside a surrogate pair: Rune's JSON reader refuses the whole view for half of one. */
const clip = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`);

/** The one line a running right shows; a long problem is cut before the branch is. */
function lineOf({ cause: { text, branch } }) {
  const [before, after] = ['Self-right: fixing ', ` on ${branch}`];
  const problem = oneLine(text.trim().split(/[\r\n]/)[0]).toWellFormed();
  const room = Math.max(MIN_PROBLEM_CHARS, MAX_LINE_CHARS - before.length - after.length);
  return clip(before + clip(problem, room) + after, MAX_LINE_CHARS);
}

/** Both facts for `repo`: `records` are its run records in store order, a ticket's last one its newest, and `rights` any repository's. */
export function ticketMarks(repo, { items, records, rights }) {
  const isBuilt = (ticket) => (records.findLast((record) => record?.ticket === ticket.id)?.slices ?? []).some(isStarted);
  const unplanned = items.filter((item) => item.kind === KIND_TICKET && isOpen(item) && sameRepo(item.repo, repo) && !item.plan);
  return {
    noPlan: new Set(unplanned.filter(isBuilt).map((ticket) => ticket.id)),
    running: rights
      .filter((right) => right.state !== 'ended' && sameRepo(right.repo, repo))
      .map((right) => ({ id: right.id, line: lineOf(right) })),
  };
}
