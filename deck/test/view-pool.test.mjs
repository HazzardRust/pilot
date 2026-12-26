/**
 * deck-view-worker S1: `GET /api/view` is built on the view pool's worker thread (spec 1, 3, 6, 7; L1-L4).
 *
 * Every test takes its own store directory; nothing here touches port 4321 or the real store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { bearer } from '../../hooks/lib/deck-secret.js';
import { deckOnAPort, tempDeck } from '../testUtils.mjs';

const { addReply, postItem, registerRun } = await import('../store.mjs');
const { forgetAgents, noteAgent } = await import('../agents.mjs');
const { snapshotParses } = await import('../store-snapshot.mjs');
const { viewOf } = await import('../view/index.mjs');
const { readDeck } = await import('../view/reads.mjs');
const { createViewPool, viewJson } = await import('../view-pool.mjs');

const ALPHA = path.resolve('D:/work/alpha'); // the native spelling the store reads back (portable-store L2)
const HOME = { screen: 'home', run: null, all: false, ticket: null, id: null };
const ask = (title) => postItem({ kind: 'question', title, body: 'A or B', repo: ALPHA, author: '' });

test('the view is built off the main thread', async (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const posted = ask('Built elsewhere');
  const before = snapshotParses();

  for (let call = 0; call < 5; call += 1) {
    const text = await viewJson(HOME);
    assert.ok(text.includes(posted.id), `view ${call} holds the item just posted`);
  }

  assert.equal(snapshotParses(), before, 'the main thread parsed no store for five views');
});

test('no stale view after a write or heartbeat', async (t) => {
  tempDeck(t);
  t.after(forgetAgents);
  registerRun({ repo: ALPHA, pid: process.pid });

  let fresh = 0;
  for (let round = 1; round <= 100; round += 1) {
    const posted = ask(`Round ${round}`);
    noteAgent({ agentId: `a${round}`, agentType: 'pilot-implementer', cwd: ALPHA });
    const view = JSON.parse(await viewJson(HOME));
    if (JSON.stringify(view).includes(posted.id) && view.regions.agents.agents.length === round) fresh += 1;
  }

  assert.equal(fresh, 100, 'every view shows the write and the heartbeat acknowledged before it');
});

test('a view shows the last reply', async (t) => {
  tempDeck(t);
  registerRun({ repo: ALPHA, pid: process.pid });
  const { id } = ask('Answered twenty times');
  const pool = createViewPool();
  t.after(() => pool.close());
  pool.start();

  let shown = 0;
  for (let round = 1; round <= 20; round += 1) {
    addReply(id, `reply number ${round}.`);
    const text = await pool.build({ ...HOME, screen: 'thread', run: ALPHA, id }, { agents: [], held: [] });
    if (text.includes(`reply number ${round}.`)) shown += 1;
  }

  assert.equal(shown, 20, 'every view holds the reply saved just before it');
});

test('the worker reads the deck in use now', async (t) => {
  const seen = [];
  for (const title of ['First deck', 'Second deck']) {
    await t.test(title, async (inner) => {
      tempDeck(inner);
      registerRun({ repo: ALPHA, pid: process.pid });
      seen.push({ id: ask(title).id, text: await viewJson(HOME) });
    });
  }

  const [first, second] = seen;
  assert.ok(first.text.includes(first.id) && !first.text.includes(second.id), 'the first view lists only its own item');
  assert.ok(second.text.includes(second.id) && !second.text.includes(first.id), 'the second view lists only its own item');
});

test('the worker never holds a process open', async (t) => {
  const dir = tempDeck(t);
  const server = pathToFileURL(path.resolve('deck/server.mjs')).href;
  // A daemon's life in miniature: stand up, serve one view, close. Nothing closes the pool.
  const script = `
    const { createDeckHttpServer } = await import(${JSON.stringify(server)});
    const deck = createDeckHttpServer({ secret: null });
    await new Promise((resolve) => deck.listen(0, '127.0.0.1', resolve));
    const response = await fetch('http://127.0.0.1:' + deck.address().port + '/api/view?screen=home');
    console.log(response.status, (await response.json()).screen);
    deck.closeAllConnections();
    deck.close();
  `;
  // A file, not `--input-type=module -e`: a worker inherits `execArgv`, and that flag refuses a file entry.
  const file = path.join(dir, 'one-view.mjs');
  fs.writeFileSync(file, script);
  const child = spawn(process.execPath, [file], {
    env: { ...process.env, PILOT_DECK_DIR: dir },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  const ended = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const timedOut = new Promise((resolve) => setTimeout(resolve, 5000, 'still running').unref());

  const outcome = await Promise.race([ended, timedOut]);
  if (outcome === 'still running') child.kill();

  assert.equal(outcome, 0, 'the child exits by itself within 5 s');
  assert.equal(out.trim(), '200 home', 'after serving the view from the worker');
});

test('the route serves the worker view', async (t) => {
  const base = await deckOnAPort(t, { secret: undefined });
  registerRun({ repo: ALPHA, pid: process.pid });
  ask('Served by the route');

  const refused = await fetch(`${base}/api/view?screen=home`);
  assert.equal(refused.status, 401);

  const response = await fetch(`${base}/api/view?screen=home&run=${encodeURIComponent(ALPHA)}`, { headers: bearer() });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  const inProcess = viewOf(readDeck(), { ...HOME, run: ALPHA });
  assert.deepEqual(await response.json(), JSON.parse(JSON.stringify(inProcess)));
});
