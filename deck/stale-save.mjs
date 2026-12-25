/** The refusal of a save that was not stored and may go through on another press (deck-in-memory L9, A2). */

import { DeckRefusal } from './deck-refusal.mjs';

/**
 * Nothing of the refused save is stored: the deck was saved since the tree it was made from, or, with a `message` that
 * says so, another process held it past the wait. It is never retried here: the caller chose what to write from that deck.
 */
export class StaleSave extends DeckRefusal {
  constructor(message = 'Not saved: the deck changed at the same moment. Try again.') {
    super(message, 409);
    this.name = 'StaleSave';
  }
}
