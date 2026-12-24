/** The refusal of a save made from a deck that has been saved since (deck-in-memory L9, A2). */

import { DeckRefusal } from './deck-refusal.mjs';

/** Nothing of the refused save is stored. It is never retried here: the caller chose what to write from the older deck. */
export class StaleSave extends DeckRefusal {
  constructor() {
    super('Not saved: the deck changed at the same moment. Try again.', 409);
    this.name = 'StaleSave';
  }
}
