/**
 * The store reads a view is computed from (rune-deck-ui, Deck reads seam): the ones the home route
 * hands `renderHomePage` positionally, folded into one object, plus the `seq` they were read at, so
 * `viewOf` stays pure and every region of one view is drawn from one read (spec 6a). That read is the
 * shared, deep-frozen store snapshot (deck-ui-keyboard-speed A3), parsed once per change of the store, so
 * every field below comes from the same parse and no region may change what it is handed.
 *
 * The roster, `listAgents()` and `heldWaits()`, lives in the daemon's main-thread memory (ADR 0024), so
 * the view pool's worker is handed it with each view job (deck-view-worker L3); main reads its own.
 */
import { limitHold } from '../agent-ending.mjs';
import { readAlertSwitch } from '../alert-switch.mjs';
import { heldWaits, listAgents } from '../agents.mjs';
import { pauseOf } from '../deck-pause.mjs';
import { rightsOf } from '../rights.mjs';
import { heardAt } from '../run-state.mjs';
import { addedOf, decksOf, seqOf } from '../store-core.mjs';
import { storeDir } from '../store-dir.mjs';
import { deckLanes } from '../store.mjs';
import { listStoredRuns } from '../store-runs.mjs';
import { deckSnapshot } from '../store-snapshot.mjs';

/** The self-rights in the store; a store that cannot be read logs and shows none, never a page that will not load. */
function readRights() {
  try {
    return rightsOf();
  } catch (err) {
    console.error('[deck] the self-rights could not be read:', err.message);
    return [];
  }
}

/** The lanes as a page draws them: `deckLanes()`, plus the self-rights its Tickets list names (self-right S6), the wait its agents are in and when an agent was last heard (run-facts S2). */
export const pageLanes = () => ({ ...deckLanes(), rights: readRights(), limit: limitHold(), heardAt });

export function readDeck({ agents, held } = { agents: listAgents(), held: heldWaits() }) {
  const deck = deckSnapshot();
  return {
    seq: seqOf(deck),
    items: deck.items,
    runs: listStoredRuns(deck),
    numbers: decksOf(deck),
    agents,
    added: addedOf(deck),
    alerts: readAlertSwitch(),
    pause: pauseOf(deck),
    lanes: pageLanes(),
    held,
    // The store directory, so a region that reads a file beside the store (the hand-off trace) keeps `viewOf` pure.
    dir: storeDir(),
  };
}
