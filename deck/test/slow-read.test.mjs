// S3 (handoff-trace spec 5): the deck logs a slow `deck_read` with its event-loop delay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import './no-open.mjs';
import { bearer } from '../../hooks/lib/deck-secret.js';
import { startScratch, stopScratch } from '../scratch.mjs';
import { loopDelayMax, noteToolTime, startLoopSampler } from '../slow-read.mjs';

startLoopSampler();

// Preloaded into the scratch daemon only: once the test drops `block-loop` in the deck's dir,
// it says so with `block-started` and holds the daemon's loop for 1.5 s. The daemon's backup
// process inherits the preload, and must not take `block-loop` in its place.
const BLOCKER = `
import fs from 'node:fs';
import path from 'node:path';
const dir = process.env.PILOT_DECK_DIR;
const timer = path.basename(process.argv[1]) === 'daemon.mjs' && setInterval(() => {
  const ask = path.join(dir, 'block-loop');
  if (!fs.existsSync(ask)) return;
  fs.rmSync(ask);
  clearInterval(timer);
  fs.writeFileSync(path.join(dir, 'block-started'), '');
  const until = Date.now() + 1500;
  while (Date.now() < until) { /* the injected block */ }
}, 20);
if (timer) timer.unref();
`;

function said(name, ms, loopDelayMs) {
  const lines = [];
  const logged = noteToolTime(name, ms, loopDelayMs, (line) => lines.push(line));
  return { logged, lines };
}

test('a slow read is logged', () => {
  assert.deepEqual(said('deck_read', 1200, 5), {
    logged: true,
    lines: ['[deck] slow deck_read 1200 ms, event-loop delay max 5 ms'],
  });
  assert.deepEqual(said('deck_read', 20, 1500), {
    logged: true,
    lines: ['[deck] slow deck_read 20 ms, event-loop delay max 1500 ms'],
  });
});

test('a quick read and other tools are not', () => {
  assert.deepEqual(said('deck_read', 20, 5), { logged: false, lines: [] });
  assert.deepEqual(said('deck_read', 1000, 1000), { logged: false, lines: [] });
  assert.deepEqual(said('deck_post', 5000, 5), { logged: false, lines: [] });
});

test('importing the module starts no timer', async (t) => {
  // Every `pilot` process imports it through the server; only the daemon samples (F1).
  const setInterval = t.mock.method(globalThis, 'setInterval');
  await import(`../slow-read.mjs?import-only=${Date.now()}`);
  assert.equal(setInterval.mock.callCount(), 0);
});

test('the loop delay is measured', async () => {
  loopDelayMax();
  // Blocked outside the timers phase, as a request handler is, then sampled before the read.
  await new Promise((resolve) => setImmediate(() => {
    const until = Date.now() + 300;
    while (Date.now() < until) { /* a synchronous block */ }
    resolve();
  }));
  await sleep(50);
  assert.ok(loopDelayMax() >= 200, 'the 300 ms block shows as a delay');
  assert.ok(loopDelayMax() < 200, 'the read resets the max');
});

test('a stall no sample has seen yet is measured', () => {
  // A read served in the same loop pass the stall ended in, as Windows serves one, before
  // any sampling timer has run: the stall it waited through still counts.
  loopDelayMax();
  const until = Date.now() + 300;
  while (Date.now() < until) { /* a synchronous block */ }
  assert.ok(loopDelayMax() >= 200, 'the 300 ms block shows as a delay');
});

test('a daemon read reaches deck.log', async (t) => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-slow-read-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const preload = path.join(scratch, 'block.mjs');
  fs.writeFileSync(preload, BLOCKER);

  const options = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = `${options ?? ''} --import=${pathToFileURL(preload).href}`.trim();
  let deck;
  try {
    deck = await startScratch();
  } finally {
    if (options === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = options;
  }
  t.after(() => stopScratch(deck.pid));

  fs.writeFileSync(path.join(deck.dir, 'block-loop'), '');
  const started = path.join(deck.dir, 'block-started');
  for (let tries = 0; tries < 100 && !fs.existsSync(started); tries += 1) await sleep(20);
  assert.ok(fs.existsSync(started), 'the daemon took the block');

  const response = await fetch(`${deck.url}/api/tool`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...bearer(deck.dir) },
    body: JSON.stringify({ name: 'deck_read', arguments: {} }),
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, 200, await response.text());

  const log = fs.readFileSync(path.join(deck.dir, 'deck.log'), 'utf8');
  const slow = log.split('\n').filter((line) => line.includes('slow deck_read'));
  assert.equal(slow.length, 1, log);
  assert.match(slow[0], /^\[deck\] slow deck_read \d+ ms, event-loop delay max (\d{4,}) ms$/);
  t.diagnostic(slow[0]);
});
