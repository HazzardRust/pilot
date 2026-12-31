/**
 * A run record keeps its ticket while that ticket's work goes on (stop-dev-servers spec 11): the deck stops the servers
 * of a stopped ticket from the worktrees its record names, so a wrong ticket id on a live run's slug would stop that
 * run's servers. Work goes on while the ticket is open, or has a walkthrough open or a landing queued or running.
 */
import { DeckRefusal } from './deck-refusal.mjs';
import { namingIn } from './item-index.mjs';
import { KIND_GATE2, KIND_TICKET, KIND_WALKTHROUGH, isOpen, repoKey } from './items.mjs';

/** Whether `ticket`'s work goes on; a ticket merged into another left its work there. */
function goesOn(ticket, items) {
  if (ticket.mergedInto !== undefined) return false;
  const named = namingIn(items, ticket.id).filter((item) => item?.ticket === ticket.id);
  return isOpen(ticket)
    || named.some((item) => item.kind === KIND_WALKTHROUGH && isOpen(item))
    || ['queued', 'running'].includes(named.findLast((item) => item.kind === KIND_GATE2)?.landing?.state);
}

/**
 * Refuses a `deck_status` that gives the record of `slug` another ticket than the one it holds (`previous`, or `{}`)
 * while that one's work goes on, unless the signed plan of the ticket sent names this slug in `repo`.
 */
export function refuseTicketChange(deck, previous, { ticket, slug, repo }) {
  if (ticket === undefined || previous.ticket === undefined || ticket === previous.ticket) return;
  const ticketOf = (id) => deck.items.find((item) => item?.id === id && item.kind === KIND_TICKET);
  const held = ticketOf(previous.ticket);
  if (!held || !goesOn(held, deck.items)) return;
  const sent = ticketOf(ticket);
  if (sent?.plan?.slug === slug && repoKey(sent.repo) === repoKey(repo)) return;
  throw new DeckRefusal(
    `the run record of ${slug} belongs to ticket ${held.id}, whose work goes on, so it cannot take ${ticket}: ` +
      `send ticket ${held.id}, or leave ticket out; another ticket's run takes a slug of its own`,
  );
}
