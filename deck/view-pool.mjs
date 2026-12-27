/**
 * The view pool (deck-view-worker L1-L4, L6, L7, ADR 0238-deck-view-worker): `GET /api/view` is built on a
 * `node:worker_threads` worker, so the main thread runs no `viewOf` and parses no store for a view, and a
 * health ping or a 401 never waits behind one.
 *
 * One worker (A1), started when the first client opens `/events`, or by a view job before that: an idle deck nobody looks
 * at has no room for it (deck-in-memory S9). It reads the whole store, then says `ready`, and a job's time begins only
 * there. Each job is posted to it as it comes and built in turn, first in, first out, so the worker never waits on a busy main for its next one (S4). The
 * roster lives in main's memory (ADR 0024), so it is taken here, at request time, and travels with the
 * job (L3); so do main's verdicts on which runs are live, for the worker never reads the process list
 * (deck-never-blocks L5). The worker shares main's environment (L4), so it reads the store directory in use now, even
 * after a test swaps `PILOT_DECK_DIR`. It is ref'd only while a job is in flight, so an idle worker never
 * keeps a process alive.
 *
 * A worker that exits, or is terminated because its load or a job took too long, fails every pending
 * job with `ViewUnavailable`, which the route answers 503, and the next job starts a fresh worker; there
 * is no in-process fallback (L7). The worker reads the store read-only (L6): a store that needs a
 * migration or a recovery comes back `needsWriter`, main's `deckSnapshot()` does the write once, and the job
 * goes again once.
 */
import { SHARE_ENV, Worker } from 'node:worker_threads';

import { heldWaits, listAgents } from './agents.mjs';
import { verdictsNow } from './liveness.mjs';
import { send } from './server-wait.mjs';
import { deckSnapshot } from './store-snapshot.mjs';

const WORKER_ENTRY = new URL('./view-worker.mjs', import.meta.url);
const JSON_TYPE = 'application/json; charset=utf-8';

/** The view worker stopped or hung; the route answers it 503, and the next job starts a fresh worker (L7). */
export class ViewUnavailable extends Error {}

/**
 * A pool of one worker building view jobs in order; `entry` is the worker's module, for a test's stand-in,
 * `timeoutMs` how long one job may go unanswered by a ready worker before it is terminated (L7), and `loadMs` how long
 * a worker may take to say it is ready.
 */
export function createViewPool({ entry = WORKER_ENTRY, timeoutMs = 10_000, loadMs = 60_000 } = {}) {
  // Every job is handed to the worker as it comes, so the worker never idles while main is busy elsewhere
  // (S4); it builds them in order, so the oldest job here is the one its next answer is for.
  const sent = [];
  let worker = null;
  let ready = false;
  let closed = false;
  // The load's until the worker is ready, then the oldest job's.
  let timer = null;

  // Drops the worker in use in `ms`. A main held past that first reads the answers waiting for it: the turn after the
  // timer does, and one of them moves or clears the limit.
  const limit = (ms, why) => {
    clearTimeout(timer);
    const mine = setTimeout(() => setImmediate(() => timer === mine && hung(worker, why)), ms);
    timer = mine;
  };
  const unlimit = () => {
    clearTimeout(timer);
    timer = null;
  };

  // The oldest job has `timeoutMs` from when the worker could start it; an empty worker holds no process.
  const watch = () => {
    if (sent.length === 0) worker?.unref();
    if (!ready) return;
    if (sent.length > 0) limit(timeoutMs, `no answer in ${timeoutMs} ms`);
    else unlimit();
  };

  // The worker in use is gone: every pending job answers, and the next job starts a fresh worker.
  const fail = (gone, reason) => {
    if (worker !== gone) return; // a dropped worker's last word: its jobs were answered when it was dropped
    worker = null;
    unlimit();
    // With no job to hear why, the log does; `close` is no failure.
    if (sent.length === 0 && !closed) console.error(`[deck] the view worker stopped (${reason}); the next view starts another`);
    for (const job of sent.splice(0)) job.reject(new ViewUnavailable(`the view worker stopped (${reason})`));
  };

  // A store the worker may not write: main writes it once, and the job goes again once (L6).
  const retryAfterWrite = (job) => {
    try {
      deckSnapshot();
    } catch (err) {
      return job.reject(err);
    }
    dispatch({ ...job, retried: true });
  };

  const start = () => {
    if (worker) return;
    const started = new Worker(entry, { env: SHARE_ENV });
    let failure = null;
    worker = started;
    ready = false;
    limit(loadMs, `not ready in ${loadMs} ms`);
    timer.unref(); // a job waiting on the load holds the process by the worker
    started.on('message', ({ ready: loaded, text, error, needsWriter }) => {
      if (worker !== started) return;
      if (loaded) {
        ready = true;
        return watch();
      }
      if (sent.length === 0) return; // only the worker in use answers, one answer per job
      const job = sent.shift();
      if (error === undefined) job.resolve(text);
      else if (needsWriter && !job.retried) retryAfterWrite(job);
      else if (needsWriter) job.reject(new ViewUnavailable(`the store still needed a writer after main read it: ${error}`));
      else job.reject(new Error(`the view worker could not build the view: ${error}`));
      watch();
    });
    // An uncaught throw in the worker arrives here before its exit; unheard, it would throw on main.
    started.on('error', (err) => (failure = err));
    started.on('exit', (code) => fail(started, failure?.message ?? `exit code ${code}`));
    started.unref(); // last: a `message` listener refs it
  };

  const hung = (stuck, why) => {
    fail(stuck, why);
    stuck.terminate().catch((err) => console.error(`[deck] a hung view worker did not terminate: ${err.message}`));
  };

  const dispatch = (job) => {
    start();
    worker.postMessage({ asked: job.asked, roster: job.roster, verdicts: verdictsNow() });
    sent.push(job);
    worker.ref();
    if (sent.length === 1) watch();
  };

  return {
    start,
    build: (asked, roster) => new Promise((resolve, reject) => dispatch({ asked, roster, resolve, reject })),
    close: async () => {
      closed = true;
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

/** Has the daemon's worker load its threads now, ahead of the view a client that just came will ask for; once it runs, nothing. */
export function startViews() {
  pool ??= createViewPool();
  pool.start();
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
