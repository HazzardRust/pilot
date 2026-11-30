/**
 * A view worker that exits mid-build (deck-view-worker S2): a job asking for the id `crash` ends the thread
 * before it answers; any other job is the real worker's, so a pool on this entry can show it starts fresh.
 * The suite's glob runs every file under `deck/test/fixtures` too; on the main thread it does nothing.
 */
import { isMainThread, parentPort } from 'node:worker_threads';

if (!isMainThread) {
  parentPort.on('message', ({ asked }) => {
    if (asked?.id === 'crash') process.exit(3);
  });
  await import('../../view-worker.mjs');
}
