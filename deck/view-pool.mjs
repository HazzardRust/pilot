/**
 * The view pool (deck-view-worker L1-L4, L6, L7, ADR NNNN-deck-view-worker): `GET /api/view` is built on a
 * `node:worker_threads` worker, so the main thread runs no `viewOf` and parses no store for a view, and a
 * health ping or a 401 never waits behind one.
 *
 * One worker (A1), started on the first view job and run one job at a time, first in, first out. The
 * roster lives in main's memory (ADR 0024), so it is taken here, at request time, and travels with the
 * job (L3). The worker shares main's environment (L4), so it reads the store directory in use now, even
 * after a test swaps `PILOT_DECK_DIR`. It is ref'd only while a job is in flight, so an idle worker never
 * keeps a process alive.
 *
 * A worker that exits, or gives a job no answer within the timeout and is terminated, fails every pending
 * job with `ViewUnavailable`, which the route answers 503, and the next job starts a fresh worker; there
 * is no in-process fallback (L7). The worker reads the store read-only (L6): a store that needs a
 * migration or a recovery comes back `needsWriter`, main's `readDeck()` does the write once, and the job
 * goes again once.
 */
import { SHARE_ENV, Worker } from 'node:worker_threads';

import { heldWaits, listAgents } from './agents.mjs';
import { send } from './server-wait.mjs';
import { readDeck } from './store-core.mjs';

const WORKER_ENTRY = new URL('./view-worker.mjs', import.meta.url);
const JSON_TYPE = 'application/json; charset=utf-8';

/** The view worker stopped or hung; the route answers it 503, and the next job starts a fresh worker (L7). */
export class ViewUnavailable extends Error {}

/**
 * A pool of one worker building view jobs in order; `entry` is the worker's module, for a test's stand-in,
 * and `timeoutMs` how long one job may go unanswered before its worker is terminated (L7).
 */
export function createViewPool({ entry = WORKER_ENTRY, timeoutMs = 10_000 } = {}) {
  const queue = [];
  let worker = null;
  let running = null;
  let timer = null;

  // The worker in use is gone: every pending job answers, and the next job starts a fresh worker.
  const fail = (gone, reason) => {
    if (worker !== gone) return; // a dropped worker's last word: its jobs were answered when it was dropped
    worker = null;
    clearTimeout(timer);
    const pending = [running, ...queue.splice(0)].filter(Boolean);
    running = null;
    for (const job of pending) job.reject(new ViewUnavailable(`the view worker stopped (${reason})`));
  };

  // A store the worker may not write: main writes it once, and the job goes again once, first in line (L6).
  const retryAfterWrite = (job) => {
    try {
      readDeck();
    } catch (err) {
      return job.reject(err);
    }
    queue.unshift({ ...job, retried: true });
  };

  const start = () => {
    const started = new Worker(entry, { env: SHARE_ENV });
    let failure = null;
    started.on('message', ({ text, error, needsWriter }) => {
      const job = running;
      if (worker !== started || job === null) return; // only the worker in use answers, one answer per job
      clearTimeout(timer);
      running = null;
      if (error === undefined) job.resolve(text);
      else if (needsWriter && !job.retried) retryAfterWrite(job);
      else if (needsWriter) job.reject(new ViewUnavailable(`the store still needed a writer after main read it: ${error}`));
      else job.reject(new Error(`the view worker could not build the view: ${error}`));
      next();
    });
    // An uncaught throw in the worker arrives here before its exit; unheard, it would throw on main.
    started.on('error', (err) => (failure = err));
    started.on('exit', (code) => fail(started, failure?.message ?? `exit code ${code}`));
    return started;
  };

  const hung = (stuck) => {
    fail(stuck, `no answer in ${timeoutMs} ms`);
    stuck.terminate().catch((err) => console.error(`[deck] a hung view worker did not terminate: ${err.message}`));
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
      return next();
    }
    timer = setTimeout(hung, timeoutMs, worker);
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

/** A test seam only: sets the pool `viewJson` builds on and returns the one it replaced, for restoring. */
export function useViewPool(stand) {
  const previous = pool;
  pool = stand;
  return previous;
}

/** The view as JSON text, built on the daemon's pool, with the roster as main holds it now. */
export function viewJson(asked) {
  pool ??= createViewPool();
  return pool.build(asked, { agents: listAgents(), held: heldWaits() });
}

/** The route's one call: the view sent as it came back from the worker, never parsed on main (L2); 503 when it is sick. */
export async function viewReply(response, asked) {
  let text;
  try {
    text = await viewJson(asked);
  } catch (err) {
    if (!(err instanceof ViewUnavailable)) throw err;
    console.error(`[deck] GET /api/view answered 503: ${err.message}`);
    return send(response, 503, JSON_TYPE, JSON.stringify({ error: err.message }));
  }
  send(response, 200, JSON_TYPE, text);
}
