/**
 * The view pool's worker (deck-view-worker L1, L2): one view job in, the view as JSON text out, so main
 * sends it without a parse or a structured clone of the view. The roster comes with the job (L3), since
 * this thread's own is empty, and so do main's live-run verdicts (deck-never-blocks L5); the store directory is main's, through the shared environment (L4). This
 * thread never writes the store (L6): it opens the database only to read, and a `deck.json` that needs a recovery is answered
 * `needsWriter`, and main does the write.
 *
 * It reads the whole store once, says `ready`, and takes jobs from there (deck-in-memory L8). The read before each job
 * then pulls only the rows newer than the tree it holds, over a connection of its own that only reads.
 */
import { parentPort } from 'node:worker_threads';

import { useVerdicts } from './liveness.mjs';
import { readOnlyStore, StoreNeedsWriter } from './store-core.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { viewOf } from './view/index.mjs';
import { readDeck } from './view/reads.mjs';

readOnlyStore();
try {
  deckSnapshot();
} catch {
  // The first job reads it again and answers what is wrong, to the client that asked.
}
parentPort.postMessage({ ready: true });

parentPort.on('message', ({ asked, roster, verdicts }) => {
  try {
    useVerdicts(verdicts);
    parentPort.postMessage({ text: JSON.stringify(viewOf(readDeck(roster), asked)) });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    parentPort.postMessage({ error, needsWriter: err instanceof StoreNeedsWriter });
  }
});
