/**
 * deck-view-worker S2: a sick view worker costs one 503, never the deck (spec 5; L6, L7).
 *
 * Every test takes its own store directory; nothing here touches port 4321 or the real store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SHARE_ENV, Worker } from 'node:worker_threads';

import { bearer } from '../../hooks/lib/deck-secret.js';
import { storeText, textKey } from '../store-text.mjs';
import { deckOnAPort, tempDeck } from '../testUtils.mjs';

const { heldWaits, listAgents } = await import('../agents.mjs');
const { storeDir, storeFile } = await import('../store-core.mjs');
const { createViewPool, useViewPool, viewJson, ViewUnavailable } = await import('../view-pool.mjs');

const EXIT_ENTRY = new URL('./fixtures/view-worker-exit.mjs', import.meta.url);
const HANG_ENTRY = new URL('./fixtures/view-worker-hang.mjs', import.meta.url);
const ANSWER_ENTRY = new URL('./fixtures/view-worker-answer.mjs', import.meta.url);
const LOAD_ENTRY = new URL('./fixtures/view-worker-load.mjs', import.meta.url);
const STORE_CORE = new URL('../store-core.mjs', import.meta.url).href;
const HOME = { screen: 'home', run: null, all: false, ticket: null, id: null };
const roster = () => ({ agents: listAgents(), held: heldWaits() });

/** How long `promise` took to settle, in ms, and the error it rejected with. */
async function timedRejection(promise) {
  const started = performance.now();
  try {
    await promise;
  } catch (err) {
    return { ms: performance.now() - started, err };
  }
  assert.fail('the job resolved');
}

test('a worker that dies mid-build costs one 503', async (t) => {
  tempDeck(t);
  const pool = createViewPool({ entry: EXIT_ENTRY });
  t.after(() => pool.close());

  const { ms, err } = await timedRejection(pool.build({ ...HOME, id: 'crash' }, roster()));
  assert.ok(err instanceof ViewUnavailable, `the job answers ViewUnavailable, not ${err}`);
  assert.ok(ms < 1000, `within 1 s, not ${Math.round(ms)} ms`);

  const view = JSON.parse(await pool.build(HOME, roster()));
  assert.equal(view.screen, 'home', 'the next job is built on a fresh worker');
});

/** A pool whose worker takes `load` ms to say ready, or never does; `setLoad` is for the next worker it starts. */
function loadingPool(t, load, limits) {
  tempDeck(t);
  const setLoad = (ms) => (process.env.VIEW_LOAD_MS = String(ms));
  setLoad(load);
  t.after(() => delete process.env.VIEW_LOAD_MS);
  const pool = createViewPool({ entry: LOAD_ENTRY, ...limits });
  t.after(() => pool.close());
  return { pool, setLoad };
}

test('a slow load is not a failed view', async (t) => {
  const { pool } = loadingPool(t, 400, { timeoutMs: 200 });

  const started = performance.now();
  assert.equal(await pool.build(HOME, roster()), 'built');
  assert.ok(performance.now() - started >= 390, 'the job waited through two time limits of loading');
});

test('a load that never ends still ends', async (t) => {
  const { pool, setLoad } = loadingPool(t, 'never', { timeoutMs: 50, loadMs: 300 });

  const { ms, err } = await timedRejection(pool.build(HOME, roster()));
  assert.ok(err instanceof ViewUnavailable, `the job answers ViewUnavailable, not ${err}`);
  assert.match(err.message, /300 ms/);
  assert.ok(ms >= 290 && ms < 5000, `at the 300 ms the load may take, not ${Math.round(ms)} ms`);

  setLoad(0);
  assert.equal(await pool.build(HOME, roster()), 'built', 'the next job is built on a fresh worker');
});

test('a main thread held past the limit reads the answer that waits', async (t) => {
  const { pool } = loadingPool(t, 0, { timeoutMs: 200 });
  assert.equal(await pool.build(HOME, roster()), 'built'); // so the worker is ready

  await new Promise((resolve) => setImmediate(resolve)); // out of the worker's own message, as a request is
  const view = pool.build(HOME, roster());
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); // main's own work, as the worker answers
  assert.equal(await view, 'built', 'the worker answered in time, so it is not cut off');
});

test('a hung worker is cut off at the timeout', async (t) => {
  const dir = tempDeck(t);
  const mark = path.join(dir, 'hang-beat');
  process.env.VIEW_HANG_MARK = mark;
  t.after(() => delete process.env.VIEW_HANG_MARK);
  const pool = createViewPool({ entry: HANG_ENTRY, timeoutMs: 200 });
  t.after(() => pool.close());

  const { ms, err } = await timedRejection(pool.build({ ...HOME, id: 'hang' }, roster()));
  assert.ok(err instanceof ViewUnavailable, `the job answers ViewUnavailable, not ${err}`);
  // A Node timer can fire a fraction of a millisecond before performance.now() reads the full delay.
  // The worker's load comes first and is not the job's, so the bound is only well under the default 10 s.
  assert.ok(ms >= 190 && ms < 5000, `at the 200 ms timeout after its load, not ${Math.round(ms)} ms`);

  // The recovery build gets its own pool at the default timeout: a fresh worker's start-up is not the 200 ms under test.
  const recovery = createViewPool({ entry: HANG_ENTRY });
  t.after(() => recovery.close());
  const view = JSON.parse(await recovery.build(HOME, roster()));
  assert.equal(view.screen, 'home', 'a recovery build is not held to the hung job\'s 200 ms');

  // The loop beats every 5 ms; a count unchanged over 100 ms, seen within 1 s, is a loop that has stopped.
  // A mark not yet written reads as empty: a worker that has not booted by the second read is indistinguishable from a terminated one.
  const readBeat = () => {
    try {
      return fs.readFileSync(mark, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return '';
      throw err;
    }
  };
  let stopped = false;
  for (let look = 0; look < 10 && !stopped; look += 1) {
    const beat = readBeat();
    await new Promise((resolve) => setTimeout(resolve, 100));
    stopped = readBeat() === beat;
  }
  assert.ok(stopped, 'the hung worker was terminated: its loop beats no more');
});

test('a dropped worker\'s late exit never fails the next job', async (t) => {
  tempDeck(t);
  const pool = createViewPool({ entry: HANG_ENTRY, timeoutMs: 200 });
  t.after(() => pool.close());

  const first = await timedRejection(pool.build({ ...HOME, id: 'hang' }, roster()));
  assert.ok(first.err instanceof ViewUnavailable, `the first job is cut off, not ${first.err}`);

  // The terminated first worker's exit arrives while the second job waits; it must not take that job with it.
  const second = await timedRejection(pool.build({ ...HOME, id: 'hang' }, roster()));
  assert.ok(second.err instanceof ViewUnavailable, `the job answers ViewUnavailable, not ${second.err}`);
  assert.match(second.err.message, /no answer in 200 ms/);
  assert.doesNotMatch(second.err.message, /exit code/);
});

test('the route answers 503 JSON', async (t) => {
  const base = await deckOnAPort(t, { secret: undefined });
  const pool = createViewPool({ entry: EXIT_ENTRY });
  const previous = useViewPool(pool);
  t.after(async () => {
    useViewPool(previous);
    await pool.close();
  });

  const sick = await fetch(`${base}/api/view?screen=home&id=crash`, { headers: bearer() });
  assert.equal(sick.status, 503);
  assert.match(sick.headers.get('content-type'), /^application\/json/);
  const { error } = await sick.json();
  assert.equal(typeof error, 'string');
  assert.ok(error.length > 0, 'the 503 says why');

  const well = await fetch(`${base}/api/view?screen=home`, { headers: bearer() });
  assert.equal(well.status, 200);
  assert.equal((await well.json()).screen, 'home');
});

/** What `readDeck` does on this store from a thread under `readOnlyStore`: the error's class name, or 'read'. */
function readOnlyRead() {
  const code = `
    const { parentPort } = require('node:worker_threads');
    import(${JSON.stringify(STORE_CORE)}).then((core) => {
      core.readOnlyStore();
      try {
        core.readDeck();
        parentPort.postMessage('read');
      } catch (err) {
        parentPort.postMessage(err instanceof core.StoreNeedsWriter ? 'StoreNeedsWriter' : String(err));
      }
    });
  `;
  const worker = new Worker(code, { eval: true, env: SHARE_ENV });
  return new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  }).finally(() => worker.terminate());
}

test('the worker never writes the store', async (t) => {
  await t.test('a store of an older version is read, and left to the take-over', async (inner) => {
    tempDeck(inner);
    const v3 = `${JSON.stringify({ version: 3, items: [], runs: [], seq: 0 }, null, 2)}\n`;
    fs.writeFileSync(storeFile(), v3);

    assert.equal(await readOnlyRead(), 'read');
    const view = JSON.parse(await viewJson(HOME));
    assert.equal(view.screen, 'home');
    assert.equal(storeText(storeDir()), v3, 'the store is byte-identical');
    assert.deepEqual(fs.readdirSync(path.dirname(storeFile())).filter((name) => /^deck\.(v3|db)/.test(name)), [], 'no backup and no database was written');
  });

  await t.test('a corrupt store with a backup to recover from', async (inner) => {
    tempDeck(inner);
    fs.writeFileSync(`${storeFile()}.bak`, `${JSON.stringify({ version: 4, items: [], runs: [], seq: 0 })}\n`);
    fs.writeFileSync(storeFile(), '{ not json');
    const key = textKey(storeDir());

    assert.equal(await readOnlyRead(), 'StoreNeedsWriter');
    assert.equal(textKey(storeDir()), key, 'the store is untouched');

    const view = JSON.parse(await viewJson(HOME));
    assert.equal(view.screen, 'home', 'the view answers once main has recovered');
  });
});

test('a worker that always needs a writer costs one retry, then one 503', async (t) => {
  tempDeck(t);
  const pool = createViewPool({ entry: ANSWER_ENTRY });
  t.after(() => pool.close());

  const { err } = await timedRejection(pool.build({ ...HOME, id: 'needs-writer' }, roster()));
  assert.ok(err instanceof ViewUnavailable, `the job answers ViewUnavailable, not ${err}`);
  assert.match(err.message, /still needed a writer/);
});

test('a worker that cannot build the view rejects with its error, answered 500', async (t) => {
  const base = await deckOnAPort(t, { secret: undefined });
  const pool = createViewPool({ entry: ANSWER_ENTRY });
  const previous = useViewPool(pool);
  t.after(async () => {
    useViewPool(previous);
    await pool.close();
  });

  const { err } = await timedRejection(pool.build({ ...HOME, id: 'other' }, roster()));
  assert.ok(!(err instanceof ViewUnavailable), 'a build error is not a sick worker');
  assert.match(err.message, /could not build the view: boom/);

  const reply = await fetch(`${base}/api/view?screen=home&id=other`, { headers: bearer() });
  assert.equal(reply.status, 500);
});

test('a store main cannot read during the retry answers 500, not 503', async (t) => {
  const base = await deckOnAPort(t, { secret: undefined });
  fs.writeFileSync(storeFile(), `${JSON.stringify({ version: 99, items: [], runs: [], seq: 0 })}\n`);
  const pool = createViewPool({ entry: ANSWER_ENTRY });
  const previous = useViewPool(pool);
  t.after(async () => {
    useViewPool(previous);
    await pool.close();
  });

  const { err } = await timedRejection(pool.build({ ...HOME, id: 'needs-writer' }, roster()));
  assert.ok(!(err instanceof ViewUnavailable), `main's own read failure, not ${err}`);

  const reply = await fetch(`${base}/api/view?screen=home&id=needs-writer`, { headers: bearer() });
  assert.equal(reply.status, 500);
});
