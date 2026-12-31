/**
 * A run record keeps its ticket while that ticket's work goes on (stop-dev-servers spec 11): the deck stops the servers
 * of a stopped ticket from the worktrees its record names, so a wrong ticket id on a live run's slug would stop that
 * run's servers. Work goes on while the ticket is open, or has a walkthrough open or a landing queued or running.
 */
import { DeckRefusal } from './deck-refusal.mjs';
import { namingIn } from './item-index.mjs';
import { KIND_GATE2, KIND_TICKET, KIND_WALKTHROUGH, isOpen, repoKey } from './items.mjs';

/** Whether `ticket`'s work goes on; a ticket merged into another left its work there. */
export function goesOn(ticket, items) {
  if (ticket.mergedInto !== undefined) return false;
  const named = namingIn(items, ticket.id).filter((item) => item?.ticket === ticket.id);
  return isOpen(ticket)
    || named.some((item) => item.kind === KIND_WALKTHROUGH && isOpen(item))
    || ['queued', 'running'].includes(named.findLast((item) => item.kind === KIND_GATE2)?.landing?.state);
}

/**
 * Refuses a `deck_status` that gives the record of `slug` another ticket than the one it holds (`previous`, or `{}`):
 * while the holder's work goes on, unless the ticket sent is open and its signed plan names this slug in `repo`; and,
 * on a free record, a closed ticket whose signed plan does not. A slug with no record yet takes any ticket.
 */
export function refuseTicketChange(deck, previous, { ticket, slug, repo }) {
  if (ticket === undefined || ticket === previous.ticket) return;
  const ticketOf = (id) => deck.items.find((item) => item?.id === id && item.kind === KIND_TICKET);
  const held = ticketOf(previous.ticket);
  const sent = ticketOf(ticket);
  const named = sent?.plan?.slug === slug && repoKey(sent.repo) === repoKey(repo);
  if (held && goesOn(held, deck.items)) {
    if (named && isOpen(sent)) return;
    throw new DeckRefusal(
      `the run record of ${slug} belongs to ticket ${held.id}, whose work goes on, so it cannot take ${ticket}: ` +
        `send ticket ${held.id}, or leave ticket out; another ticket's run takes a slug of its own`,
    );
  }
  if (previous.slug !== undefined && sent && !isOpen(sent) && !named) {
    throw new DeckRefusal(`ticket ${ticket} is closed, so it cannot take the run record of ${slug}: send an open ticket, or leave ticket out`);
  }
}
