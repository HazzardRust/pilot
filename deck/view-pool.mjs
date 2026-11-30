/**
 * The view pool (deck-view-worker L1-L4, ADR NNNN-deck-view-worker): `GET /api/view` is built on a
 * `node:worker_threads` worker, so the main thread runs no `viewOf` and parses no store for a view, and a
 * health ping or a 401 never waits behind one.
 *
 * One worker (A1), started on the first view job and run one job at a time, first in, first out. The
 * roster lives in main's memory (ADR 0024), so it is taken here, at request time, and travels with the
 * job (L3). The worker shares main's environment (L4), so it reads the store directory in use now, even
 * after a test swaps `PILOT_DECK_DIR`. It is ref'd only while a job is in flight, so an idle worker never
 * keeps a process alive. A worker that exits fails every pending job, which the route answers as it
 * answers any throw; there is no in-process fallback (L7).
 */
import { SHARE_ENV, Worker } from 'node:worker_threads';

import { heldWaits, listAgents } from './agents.mjs';
import { send } from './server-wait.mjs';

const WORKER_ENTRY = new URL('./view-worker.mjs', import.meta.url);

/** A pool of one worker building view jobs in order; `entry` is the worker's module, for a test's stand-in. */
export function createViewPool({ entry = WORKER_ENTRY } = {}) {
  const queue = [];
  let worker = null;
  let running = null;

  const start = () => {
    const started = new Worker(entry, { env: SHARE_ENV });
    let failure = null;
    started.on('message', ({ text, error }) => {
      const job = running;
      if (job === null) return; // only the worker posts here, one answer per job
      running = null;
      if (error === undefined) job.resolve(text);
      else job.reject(new Error(`the view worker could not build the view: ${error}`));
      next();
    });
    // An uncaught throw in the worker arrives here before its exit; unheard, it would throw on main.
    started.on('error', (err) => (failure = err));
    started.on('exit', (code) => {
      if (worker === started) worker = null;
      const pending = [running, ...queue.splice(0)].filter(Boolean);
      running = null;
      const reason = failure?.message ?? `exit code ${code}`;
      for (const job of pending) job.reject(new Error(`the view worker stopped (${reason})`));
    });
    return started;
  };

  const next = () => {
    if (running !== null) return;
    if (queue.length === 0) return worker?.unref();
    worker ??= start();
    running = queue.shift();
    worker.ref();
    try {
      worker.postMessage({ asked: running.asked, roster: running.roster });
    } catch (err) {
      // A job that cannot be cloned fails alone, and the queue behind it moves on.
      const job = running;
      running = null;
      job.reject(err);
      next();
    }
  };

  return {
    build: (asked, roster) =>
      new Promise((resolve, reject) => {
        queue.push({ asked, roster, resolve, reject });
        next();
      }),
    close: async () => {
      await worker?.terminate();
    },
  };
}

let pool = null;

/** The view as JSON text, built on the daemon's pool, with the roster as main holds it now. */
export function viewJson(asked) {
  pool ??= createViewPool();
  return pool.build(asked, { agents: listAgents(), held: heldWaits() });
}

/** The route's one call: the view sent as it came back from the worker, never parsed on main (L2). */
export async function viewReply(response, asked) {
  send(response, 200, 'application/json; charset=utf-8', await viewJson(asked));
}
