/**
 * The one post and press rule for the gated kinds (gate1-over-plain-questions L2-L5, ADR 0029 as
 * amended): which open questions refuse a gate's post, and which its Sign-off press and signed close.
 * A gate1 or signoff posts over a plain question and its press waits for it; a blocking one refuses both.
 * A gate2 is unchanged: post and press are its ticket's open blocking items (yellow-lane L3).
 */

import { KIND_GATE1, KIND_GATE2, KIND_SIGNOFF, gate2Blockers, holdsGates, isBlocking, sameRepo } from './items.mjs';

/** `{ post, press }`: the ids of the open questions holding the post and the press of a gate of `kind`. */
export function gateHolds(items, { kind, repo, ticket }) {
  if (kind === KIND_GATE2) {
    const blocking = gate2Blockers(items, ticket);
    return { post: blocking, press: ticket === undefined ? [] : blocking };
  }
  if (kind !== KIND_GATE1 && kind !== KIND_SIGNOFF) return { post: [], press: [] };
  const held = items
    .filter((item) => holdsGates(item) && sameRepo(item.repo, repo))
    // A gate1 waits only for its own ticket's questions (ticket-states spec 17; standard-steps A3): one naming no ticket holds none.
    .filter((item) => kind !== KIND_GATE1 || (item.ticket !== undefined && item.ticket === ticket));
  return { post: held.filter(isBlocking).map((item) => item.id), press: held.map((item) => item.id) };
}
