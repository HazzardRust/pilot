/**
 * Runs one synchronous function off the main thread (deck-never-blocks L1, L2, ADR NNNN-deck-never-blocks): a
 * git call or a process-list read holds its thread for up to seconds, and on main every page waits with it.
 * The functions stay synchronous, since the CLI shares them; the worker is what makes one not block.
 *
 * One worker per job, ended once it answers: creating one costs main 1-4 ms, and no job waits behind another.
 */
import { SHARE_ENV, Worker } from 'node:worker_threads';

import { mark } from './hold-log.mjs';
import { DeckRefusal } from './store-core.mjs';

const WORKER_ENTRY = new URL('./off-main-worker.mjs', import.meta.url);

/**
 * What `fn`, an export of `file` (relative to `deck/`), returns for `args`. Both names are literals in the caller,
 * never anything from a request (L2). A `DeckRefusal` it throws rejects as one; any other throw, or a worker that
 * ends without an answer, as an `Error`.
 */
export function offMain(file, fn, ...args) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_ENTRY, { env: SHARE_ENV, workerData: { file, fn, args } });
    worker.once('message', ({ value, error, refusal }) => {
      mark(`job:${fn}`); // what waited on the answer runs from here (deck-never-blocks spec 3)
      if (refusal) reject(new DeckRefusal(refusal.message, refusal.status));
      else if (error !== undefined) reject(new Error(error));
      else resolve(value);
      void worker.terminate(); // a module the job loaded may hold a handle that would keep the thread
    });
    worker.once('error', reject);
    // After an answer or an error this settles nothing.
    worker.once('exit', (code) => reject(new Error(`the worker running ${fn} stopped with no answer (exit code ${code})`)));
  });
}

let reading = null;

/** The process list, read off main; everyone who asks while a read is out gets that read's rows (E3). */
export function readTable() {
  reading ??= offMain('./procs.mjs', 'processTable').finally(() => {
    reading = null;
  });
  return reading;
}
