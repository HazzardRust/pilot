#!/usr/bin/env node
/**
 * idle-listen S2 (spec 2, L8): the Stop hook holds an idle pilot whose repository has no wait parked before the
 * let-go time, re-reading once after 3 s so a background wait started in the same turn has time to park; a wait
 * that parks passes, and past the let-go time the turn ends.
 *
 * `run` against a real deck on a port the system hands out, never 4321, in a scratch store. The parked wait is
 * the pilot's own `deck_wait`, parked on the daemon.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const deck = require('../lib/deck.js');
const stopGate = require('../stop-gate.js');

const REASON = 'idle: no pilot wait is listening; start one background `pilot wait`';
const HOUR = 60 * 60_000;

/** A deck of its own with one item of activity in `repo`, `ago` ms old, and a session on it. */
async function idleRepo(t, session, ago) {
  await import('../../deck/test/no-open.mjs');
  const utils = await import('../../deck/testUtils.mjs');
  const base = await utils.deckOnAPort(t);
  const before = { PILOT_DECK_PORT: process.env.PILOT_DECK_PORT, CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR };
  process.env.PILOT_DECK_PORT = new URL(base).port;
  delete process.env.CLAUDE_PROJECT_DIR; // the hook reads the payload's cwd
  t.after(function () {
    for (const name of Object.keys(before)) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  });
  const repo = path.resolve('D:/work/idle');
  // No `recommended`: an old question with one would have its default taken, which is fresh activity.
  utils.postStored({ kind: 'question', title: 'Which store?', body: 'A or B', repo: repo, postedAt: new Date(Date.now() - ago).toISOString() });
  deck.startState(session, 0);
  return { repo: repo, base: base, utils: utils };
}

const stop = function (session, repo) {
  return stopGate.run({ session_id: session, cwd: repo, hook_event_name: 'Stop', stop_hook_active: false });
};

/** The pilot's own `deck_wait` on `repo`, parked on an item no reply is on until the test ends. */
function parkWait(t, base, repo) {
  const parked = new AbortController();
  t.after(function () { parked.abort(); });
  return fetch(base + '/api/tool', {
    method: 'POST', signal: parked.signal, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'deck_wait', arguments: { repo: repo, item: 'itm_parked', timeout: 120000 } }),
  }).catch(function () { /* aborted at the test's end */ });
}

/**
 * The hook pointed at a proxy of `base` whose `/api/record` answer is the daemon's own, passed through `edit`:
 * a daemon that serves the record a field short or out of shape.
 */
async function recordEdited(t, base, edit) {
  const http = require('node:http');
  const proxy = http.createServer(async function (request, response) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const upstream = await fetch(base + request.url, {
      method: request.method, headers: { 'content-type': 'application/json' },
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    });
    let body = Buffer.from(await upstream.arrayBuffer());
    if (new URL(request.url, base).pathname === '/api/record') body = Buffer.from(JSON.stringify(edit(JSON.parse(String(body)))));
    response.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json' });
    response.end(body);
  });
  await new Promise(function (resolve) { proxy.listen(0, '127.0.0.1', resolve); });
  t.after(function () { return new Promise(function (resolve) { proxy.closeAllConnections(); proxy.close(resolve); }); });
  process.env.PILOT_DECK_PORT = String(proxy.address().port);
}

test('an idle pilot with no wait is held', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c1';
  const { repo } = await idleRepo(t, session, 0);
  assert.deepStrictEqual(await stop(session, repo), { decision: 'block', reason: REASON });
});

test('a parked wait passes', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c2';
  const { repo, base } = await idleRepo(t, session, 0);
  let parking = null;
  // Started in the same turn: it parks a second after the turn ends, inside the 3 s re-read.
  const timer = setTimeout(function () { parking = parkWait(t, base, repo); }, 1000);
  t.after(function () { clearTimeout(timer); });
  assert.strictEqual(await stop(session, repo), null);
  assert.ok(parking, 'the wait parked during the stop');
});

test('past the let-go time passes', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c3';
  const { repo } = await idleRepo(t, session, 2 * HOUR);
  assert.strictEqual(await stop(session, repo), null);
});

test('a pilot handing off is not held', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c4';
  const { repo, utils } = await idleRepo(t, session, 0);
  utils.postStored({ kind: 'handoff', title: 'Handoff', body: 'Stash at docs/x.md.', repo: repo });
  assert.strictEqual(await stop(session, repo), null);
});

test('the record passed through unedited still holds', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c7';
  const { repo, base } = await idleRepo(t, session, 0);
  await recordEdited(t, base, function (answer) { return answer; });
  assert.deepStrictEqual(await stop(session, repo), { decision: 'block', reason: REASON });
});

test('a record without listening holds nothing', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c5';
  const { repo, base } = await idleRepo(t, session, 0);
  await recordEdited(t, base, function (answer) { delete answer.listening; return answer; });
  assert.strictEqual(await stop(session, repo), null);
});

test('an unparseable let-go time holds nothing', async function (t) {
  const session = '0123a0b2-0000-4000-8000-0000000000c6';
  const { repo, base } = await idleRepo(t, session, 0);
  await recordEdited(t, base, function (answer) { answer.idle.letGoAt = 'not a time'; return answer; });
  assert.strictEqual(await stop(session, repo), null);
});
