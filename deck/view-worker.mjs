/**
 * The view pool's worker (deck-view-worker L1, L2): one view job in, the view as JSON text out, so main
 * sends it without a parse or a structured clone of the view. The roster comes with the job (L3), since
 * this thread's own is empty; the store directory is main's, through the shared environment (L4).
 */
import { parentPort } from 'node:worker_threads';

import { viewOf } from './view/index.mjs';
import { readDeck } from './view/reads.mjs';

parentPort.on('message', ({ asked, roster }) => {
  try {
    parentPort.postMessage({ text: JSON.stringify(viewOf(readDeck(roster), asked)) });
  } catch (err) {
    parentPort.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
});
