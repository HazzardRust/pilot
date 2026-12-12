/**
 * Who may pass a thread, and to whom (thread-transfer §3, A1, A2; ADR 0041 A3, A4).
 *
 * The one copy of the pass rule: `addPilotMessage` refuses with its text, and the fallback
 * note asks `passesTo` whether a pass back is offered. A thread passes only to a kind in `PASS_KINDS`; a chat or a user thread
 * is always the pilot's; only the owner passes, or the pilot taking a thread from another
 * owner; and beyond pilot and qa only a question or a report passes (A2), so a gate, a
 * walkthrough, a signoff, a handoff or a lesson stays with the kinds that answer for it.
 */

import { KIND_CHAT, KIND_QUESTION, KIND_REPORT, KIND_USER, PASS_KINDS, messagesOf, ownerOf } from './items.mjs';

/** The thread kinds a pass may carry beyond pilot and qa (A2). */
const PASS_THREAD_KINDS = Object.freeze([KIND_QUESTION, KIND_REPORT]);

/** Pilot and qa take any thread they may be passed; every other receiver takes `PASS_THREAD_KINDS` only. */
const TAKES_ANY = Object.freeze(['pilot', 'qa']);

/** Whether a thread of `kind` may be passed to `to` at all, whoever passes it (A1, A2). */
export const passesTo = (to, kind) => PASS_KINDS.includes(to) && (TAKES_ANY.includes(to) || PASS_THREAD_KINDS.includes(kind));

/** The refusal of a writer that does not own `item`: it names the owner, so the agent refused knows where its point goes (spec 4). */
export const ownerRefusal = (item) =>
  `item ${item.id} is owned by ${ownerOf(item)}; send your point to ${ownerOf(item)}, which says it here`;

/** When the latest pass carrying the reply at `index` was said, or undefined when none carried it (§2). */
export function passedAt(item, index) {
  const { seq } = messagesOf(item)[index] ?? {};
  return messagesOf(item).find((message) => Array.isArray(message.carries) && message.carries.includes(seq))?.repliedAt;
}

/**
 * Null when `writer` (an author kind) may pass `item` to `to`, else the refusal's text.
 * A refusal for the writer names the owner, so the agent refused knows where its point goes.
 */
export function passRefusal(item, writer, to) {
  if (!PASS_KINDS.includes(to)) {
    return `item ${item.id} cannot pass to ${JSON.stringify(to)}: a thread passes to one of ${PASS_KINDS.join(', ')}`;
  }
  if (item.kind === KIND_CHAT || item.kind === KIND_USER) return `item ${item.id} is a ${item.kind} thread, and one is always the pilot's`;
  const owner = ownerOf(item);
  if (writer !== owner && !(writer === 'pilot' && to !== owner)) return ownerRefusal(item);
  if (!passesTo(to, item.kind)) {
    return `item ${item.id} is a ${item.kind}: only a question or a report passes beyond ${TAKES_ANY.join(', ')}`;
  }
  return null;
}
