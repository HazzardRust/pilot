/**
 * A view worker that never answers (deck-view-worker S2): a job asking for the id `hang` loops forever, so only
 * a terminate ends it, writing a rising count to `VIEW_HANG_MARK` (when set) so a test can see it stop. Any
 * other job is the real worker's, so a pool on this entry can show it starts fresh. The suite's glob runs
 * every file under `deck/test/fixtures` too; on the main thread it does nothing.
 *
 * It wraps the real worker's one listener, as `view-worker-exit.mjs` does and for its reason.
 */
import fs from 'node:fs';
import { isMainThread, parentPort } from 'node:worker_threads';

if (!isMainThread) {
  const on = parentPort.on.bind(parentPort);
  parentPort.on = (event, real) => on(event, (job) => {
    if (job.asked?.id !== 'hang') return real(job);
    const pause = new Int32Array(new SharedArrayBuffer(4));
    for (let beat = 0; ; beat += 1) {
      if (process.env.VIEW_HANG_MARK) fs.writeFileSync(process.env.VIEW_HANG_MARK, String(beat));
      Atomics.wait(pause, 0, 0, 5);
    }
  });
  await import('../../view-worker.mjs');
}
