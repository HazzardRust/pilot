/**
 * The store reads a view is computed from (rune-deck-ui, Deck reads seam): the ones the home route
 * hands `renderHomePage` positionally, folded into one object, plus the `seq` they were read at, so
 * `viewOf` stays pure and every region of one view is drawn from one read (spec 6a). That read is the
 * shared, deep-frozen store snapshot (deck-ui-keyboard-speed A3), parsed once per change of the store, so
 * every field below comes from the same parse and no region may change what it is handed.
 */
import { readAlertSwitch } from '../alert-switch.mjs';
import { heldWaits, listAgents } from '../agents.mjs';
import { addedOf, decksOf, seqOf } from '../store-core.mjs';
import { deckLanes } from '../store.mjs';
import { listStoredRuns } from '../store-runs.mjs';
import { deckSnapshot } from '../store-snapshot.mjs';

export function readDeck() {
  const deck = deckSnapshot();
  return {
    seq: seqOf(deck),
    items: deck.items,
    runs: listStoredRuns(deck),
    numbers: decksOf(deck),
    agents: listAgents(),
    added: addedOf(deck),
    alerts: readAlertSwitch(),
    lanes: deckLanes(),
    held: heldWaits(),
  };
}
