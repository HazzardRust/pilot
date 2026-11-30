/**
 * A view worker that never answers (deck-view-worker S2): a job asking for the id `hang` loops forever, so only
 * a terminate ends it, writing a rising count to `VIEW_HANG_MARK` (when set) so a test can see it stop. Any
 * other job is the real worker's, so a pool on this entry can show it starts fresh.
 */
import fs from 'node:fs';
import { parentPort } from 'node:worker_threads';

parentPort.on('message', ({ asked }) => {
  if (asked?.id !== 'hang') return;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (let beat = 0; ; beat += 1) {
    if (process.env.VIEW_HANG_MARK) fs.writeFileSync(process.env.VIEW_HANG_MARK, String(beat));
    Atomics.wait(pause, 0, 0, 5);
  }
});

await import('../../view-worker.mjs');
