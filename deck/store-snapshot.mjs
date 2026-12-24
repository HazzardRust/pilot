/**
 * The parsed store the readers share (deck-ui-keyboard-speed spec 4, A3, L5, ADR 0236; deck-in-memory spec 1).
 * `deckSnapshot()` is the one deep-frozen tree `readDeck()` drafts over and `writeDeck()` replaces, so a reader that
 * tries to change it throws instead of changing what the next reader sees, and a save here reads back only its own rows.
 * `store-tree.mjs` holds it.
 */

import { currentTree } from './store-core.mjs';
import { storeDir } from './store-dir.mjs';
import { keyOf, parsesSoFar } from './store-tree.mjs';

/** The store's identity now, never a parse: it changes with every save, and when a hand changes a file. */
export const storeKey = () => keyOf(storeDir());

/** The shared tree, read whole again only when another process or a hand puts a deck or a machine file there. */
export const deckSnapshot = () => currentTree();

/** How many times this process read the whole store, for the tests that pin a started deck to none. */
export const snapshotParses = () => parsesSoFar();
