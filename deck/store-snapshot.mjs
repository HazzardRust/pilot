/**
 * The parsed store the readers share (deck-ui-keyboard-speed spec 4, A3, L5, ADR 0236; deck-in-memory spec 1).
 * `deckSnapshot()` is the one deep-frozen tree `readDeck()` drafts over and `writeDeck()` replaces, so a reader that
 * tries to change it throws instead of changing what the next reader sees, and a save here costs no parse.
 * `store-tree.mjs` holds it.
 */

import { currentTree, storeFile } from './store-core.mjs';
import { keyOf, parsesSoFar } from './store-tree.mjs';

/** The store's identity now, stat-only: `deck.json`'s path and stat key, and `machine.json`'s beside it. */
export const storeKey = () => keyOf(storeFile());

/** The shared tree, parsed again only when another process or a hand changes `deck.json` or `machine.json`. */
export const deckSnapshot = () => currentTree();

/** How many times this process parsed the store, for the tests that pin a started deck to none. */
export const snapshotParses = () => parsesSoFar();
