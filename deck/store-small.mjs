/** The two writes of a small job (`small.mjs`): a red ticket starts as one, and one that outgrew it is planned like any other. */
import { KIND_GATE1, KIND_TICKET, isOpen, stateOf, unansweredBlockers } from './items.mjs';
import { NEVER, SMALL, busySmallOf } from './small.mjs';
import { DeckRefusal, readDeck, touchRuns, writeDeck } from './store-core.mjs';
import { enterStage } from './store-stage.mjs';

function openTicket(deck, id) {
  const ticket = deck.items.find((item) => item.id === id);
  if (ticket?.kind !== KIND_TICKET || !isOpen(ticket)) throw new DeckRefusal(`item ${id} is not an open ticket`);
  return ticket;
}

/** Starts red ticket `id` as a small job: out of its lane at once, so a planning lane it held is free. Returns the ticket. */
export function startSmall(id, sensitive) {
  if (typeof sensitive !== 'boolean') throw new DeckRefusal(`deck_ticket small says sensitive: true or false, whether the work touches ${NEVER}`);
  if (sensitive) throw new DeckRefusal(`item ${id} is never small: it touches ${NEVER}; plan it in full`);
  const deck = readDeck();
  const ticket = openTicket(deck, id);
  if (stateOf(ticket) !== 'red') throw new DeckRefusal(`item ${id} is ${stateOf(ticket)}; only a red ticket starts as a small job`);
  const [question] = unansweredBlockers(deck.items, id);
  if (question) throw new DeckRefusal(`item ${id} has an open blocking question, ${question}; it starts once the user answers`);
  const gate1 = deck.items.find((item) => item.kind === KIND_GATE1 && item.ticket === id && isOpen(item));
  if (gate1) throw new DeckRefusal(`gate1 ${gate1.id} is open on ${id}; the user signs it, and the plan is built, or dismisses it`);
  const busy = busySmallOf(deck.items, ticket.repo);
  if (busy.length >= SMALL.jobs) throw new DeckRefusal(`${busy.length} small jobs are under way here (${busy.map((job) => job.id).join(', ')}), and ${SMALL.jobs} is the most at once`);
  enterStage(deck, ticket, 'small');
  delete ticket.live;
  ticket.smallAt = new Date().toISOString(); // what an earlier round signed or reviewed says nothing of this one
  touchRuns(deck, ticket.repo);
  writeDeck(deck);
  return ticket;
}

/** Sends small job `id` to the planning queue's head; its branch and record stay for the plan to read. Returns the ticket. */
export function makeFull(id) {
  const deck = readDeck();
  const ticket = openTicket(deck, id);
  if (stateOf(ticket) !== 'small') throw new DeckRefusal(`item ${id} is ${stateOf(ticket)}; only a small job is made a full one`);
  const gate2 = deck.items.find((item) => item.kind === 'gate2' && item.ticket === id && isOpen(item));
  if (gate2) throw new DeckRefusal(`gate2 ${gate2.id} is open on ${id}; the user dismisses it first`);
  enterStage(deck, ticket, 'red', 'head');
  delete ticket.smallAt;
  touchRuns(deck, ticket.repo);
  writeDeck(deck);
  return ticket;
}
