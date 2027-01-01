/**
 * Who may pass a thread, and to whom (thread-transfer §3, A1, A2; ADR 0041 A3, A4).
 *
 * The one copy of the pass rule: `addPilotMessage` refuses with its text, and the fallback
 * note asks `passesTo` whether a pass is offered. A thread passes only to a kind in `PASS_KINDS`; a chat or a user thread
 * is always the pilot's; only the owner passes, or the pilot taking a thread from another
 * owner; and beyond pilot and qa only a question or a report passes (A2), so a gate, a
 * walkthrough, a signoff, a handoff or a lesson stays with the kinds that answer for it.
 */

import { DeckRefusal } from './deck-refusal.mjs';
import {
  HELPER_KINDS, KIND_CHAT, KIND_QUESTION, KIND_REPORT, KIND_STEPS, KIND_USER, KIND_WALKTHROUGH, OWNER_KINDS, PASS_KINDS, PILOTS_OWN,
  isOpen, isRecord, messagesOf, newestSaidFirst, ownerOf, sameRepo, stateOf,
} from './items.mjs';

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
 * Records a pass on the user's last run of messages, for "Seen by" (walkthrough-pictures spec 5, A8): each one `from`, the
 * owner until now, had taken or been passed. Asked before the pass unhands a reply. Agents may have written since the run;
 * a line of the deck's own does not split it.
 */
export function notePass(item, from, to) {
  if (from === to) return;
  const said = messagesOf(item).filter((message) => message.from !== 'deck' && message.author !== 'deck');
  const last = said.findLastIndex((message) => message.from === 'user');
  for (let at = last; said[at]?.from === 'user'; at -= 1) {
    const reply = said[at];
    if (reply.passedOn?.at(-1) === from) reply.passedOn.push(to);
    else if ([reply.deliveredTo].flat().includes(from)) reply.passedOn = [...(reply.passedOn ?? [from]), to];
  }
}

/** Who took a user's reply, and each agent it was then passed to, oldest first. Names of `OWNER_KINDS` only, so a hand-edited store draws nothing else. */
export function seenChain(reply) {
  const known = (names) => names.filter((name) => OWNER_KINDS.includes(name));
  const [first, ...passed] = known(Array.isArray(reply.passedOn) ? reply.passedOn : []);
  if (passed.length) return { by: [first], passed };
  return { by: reply.deliveredAt ? known([...new Set([reply.deliveredTo].flat())]) : [], passed: [] };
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

/**
 * The agent a thread defaults to when a session starts fresh (ADR 0310): the one stored at post, else, for a thread
 * stored before there was one, the same rule read now. It says who to start and locks nothing: `ownerOf` still says
 * whose the replies are, and `passRefusal` who may take the thread.
 */
export function defaultAgentOf(item, items) {
  if (PILOTS_OWN.includes(item.kind)) return 'pilot';
  if (OWNER_KINDS.includes(item.defaultAgent)) return item.defaultAgent;
  if (item.kind === KIND_WALKTHROUGH && item.ticket) return 'qa';
  const ticket = item.kind === KIND_QUESTION && item.ticket ? items.find(({ id }) => id === item.ticket) : undefined;
  if (ticket && stateOf(ticket) === 'red') return 'architect';
  return OWNER_KINDS.includes(item.author) ? item.author : 'pilot';
}

/** Whether `agent` could write on `item` once started: it owns it, may be passed it, or helps on the pilot's own. */
const mayHold = (agent, item) =>
  agent === ownerOf(item) || (!PILOTS_OWN.includes(item.kind) && (passesTo(agent, item.kind) || (HELPER_KINDS.includes(agent) && ownerOf(item) === 'pilot')));

/** The default agent to store on a new `item`: `named` by its poster, else the rule's. Throws on a name that could never hold it. */
export function defaultAgentAtPost(item, named, items) {
  if (named === undefined) return defaultAgentOf(item, items);
  if (OWNER_KINDS.includes(named) && mayHold(named, item)) return named;
  throw new DeckRefusal(`defaultAgent must be an agent that can hold a ${item.kind}: ${OWNER_KINDS.filter((kind) => mayHold(kind, item)).join(', ')}`);
}

/**
 * The open threads of `repo` a fresh pilot starts an agent on, newest first: `{ id, agent, pass }`, `pass` when the thread
 * is another's and goes over with `to:`. Left out: a record, a steps thread (the deck starts its explorer) and one whose
 * agent `isLive`.
 */
export function agentsToStart(items, repo, isLive) {
  return items
    .filter((item) => isOpen(item) && sameRepo(item.repo, repo) && !isRecord(item) && item.kind !== KIND_STEPS)
    .sort(newestSaidFirst)
    .map((item) => ({ item, agent: defaultAgentOf(item, items) }))
    .filter(({ item, agent }) => agent !== 'pilot' && mayHold(agent, item) && !isLive(agent))
    .map(({ item, agent }) => ({ id: item.id, agent, pass: ownerOf(item) !== agent && passesTo(agent, item.kind) }));
}

/**
 * What a reply handed over by the fallback says beside its text (ADR 0045), so the pilot knows it holds another kind's
 * thread: which agent to message, or start when none answers, and how the thread goes over. Every path that hands the pilot one prints this as
 * given. `unheard`: the owner was busy, and never picked the reply up. A kind that cannot be handed the thread is not named to start.
 */
export function fallbackNote({ itemId, kind, owner }, unheard) {
  const passed = passesTo(owner, kind);
  const start = passed || (HELPER_KINDS.includes(owner) && kind !== KIND_STEPS)
    ? `SendMessage ${itemId} to your running pilot:pilot-${owner} agent first, and start one on it only when none answers` +
      (passed ? `; pass it the thread with deck_reply and to: "${owner}"` : '') +
      '; answer it yourself only when that agent cannot be started.'
    : null;
  if (unheard) return `unheard by ${owner}` + (start ? `: ${start}` : '');
  return `This was ${owner}'s thread, and ${owner} did not pick this reply up in time, so the deck has handed the thread to you: ` +
    (start ?? `answer it; a thread cannot be passed back to ${owner}.`);
}
