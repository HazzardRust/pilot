/**
 * A view worker that exits mid-build (deck-view-worker S2): a job asking for the id `crash` ends the thread
 * before it answers; any other job is the real worker's, so a pool on this entry can show it starts fresh.
 * The suite's glob runs every file under `deck/test/fixtures` too; on the main thread it does nothing.
 *
 * It wraps the real worker's one listener and adds none of its own: on Node 22.13 a listener added before the
 * `await` takes the first job while the real worker is still loading, and that job is never answered.
 */
import { isMainThread, parentPort } from 'node:worker_threads';

if (!isMainThread) {
  const on = parentPort.on.bind(parentPort);
  parentPort.on = (event, real) => on(event, (job) => {
    if (job.asked?.id === 'crash') process.exit(3);
    else real(job);
  });
  await import('../../view-worker.mjs');
}
