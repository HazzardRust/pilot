/**
 * idle-listen S1, spec 1, 3; L2.
 *
 * The pilot's `pilot wait` reads `/api/record`'s `idle` before it parks and after each empty poll: its deadline is the
 * sooner of its timeout and the let-go time, and at the let-go time it prints `LET GO after <n> idle minutes` and
 * exits 0. A stand-in deck on an ephemeral port serves the record, never 4321.
 */

import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import './no-open.mjs';

// The suite's own home and deck secret, so the wait under test never reads the user's store.
import { aTicket, deckOnAPort, takeLive } from '../testUtils.mjs';

const { wait } = await import('../wait.mjs');

const REPO = path.resolve('D:/work/pilot');

/** `/api/record`'s `idle` for this test's repository off the real daemon on its own store. */
async function idleServed(base) {
  const answer = await fetch(`${base}/api/record?repo=${encodeURIComponent(REPO)}`);
  assert.equal(answer.status, 200);
  return (await answer.json()).idle;
}

test('the record serves idle: its let-go time while nothing is live, none once a ticket is live', async (t) => {
  const base = await deckOnAPort(t);
  const ticket = aTicket('Waiting', 'red');
  const idle = await idleServed(base);
  assert.equal(idle.idle, true);
  assert.equal(idle.limitMinutes, 60);
  assert.equal(Date.parse(idle.letGoAt) - Date.parse(idle.since), 60 * 60_000);
  assert.ok(Date.parse(idle.since) >= Date.parse(ticket.postedAt), 'the clock starts at the newest activity');

  takeLive(ticket.id);
  assert.deepEqual({ ...(await idleServed(base)), since: null }, { idle: false, since: null, letGoAt: null, limitMinutes: 60, wakes: [] });
});

/** A stand-in deck answering the start-up check, `/api/record` with `record()`, and every park with nothing. */
async function stubDeck(t, record) {
  const server = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      if (request.url.startsWith('/api/record?')) return response.end(JSON.stringify(record()));
      response.end(request.method === 'GET' ? '{"runs":[]}' : JSON.stringify({ content: [{ type: 'text', text: '{"items":[],"replies":[]}' }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  process.env.PILOT_DECK_PORT = String(server.address().port);
}

async function waitAs(kind, timeoutMinutes) {
  const said = [];
  const started = Date.now();
  const code = await wait({ repo: REPO, kind, timeoutMinutes, pollMs: 200, say: (line) => said.push(line), warn: (line) => said.push(line), ...(kind === 'pilot' ? {} : { item: 'itm_x' }) });
  return { code, printed: said.join(''), took: Date.now() - started };
}

const idleIn = (ms, limitMinutes = 2) => ({ idle: true, since: new Date(Date.now() + ms - limitMinutes * 60_000).toISOString(), letGoAt: new Date(Date.now() + ms).toISOString(), limitMinutes });

test('the wait lets go at the let-go time', async (t) => {
  const idle = idleIn(2000);
  await stubDeck(t, () => ({ idle }));
  const { code, printed, took } = await waitAs('pilot', 1);
  assert.equal(code, 0);
  assert.match(printed, /^LET GO after 2 idle minutes: run pilot handoff --idle$/m);
  assert.doesNotMatch(printed, /NO REPLY/);
  assert.ok(took >= 1900 && took < 30_000, `it let go at the let-go time, not its timeout (${took} ms)`);
});

test('a let-go time later than the timeout leaves the timeout', async (t) => {
  const idle = idleIn(60 * 60_000);
  await stubDeck(t, () => ({ idle }));
  const { code, printed } = await waitAs('pilot', 0.01);
  assert.equal(code, 0);
  assert.match(printed, /NO REPLY after 0.01 minutes/);
  assert.doesNotMatch(printed, /LET GO/);
});

for (const [name, idle] of [
  ['a live run', { idle: false, since: null, letGoAt: null, limitMinutes: 2 }],
  ['an unreadable let-go time', { idle: true, since: null, letGoAt: 'soon', limitMinutes: 2 }],
  ['a limit that is not a positive integer', { ...idleIn(-1000), limitMinutes: '2\nREPLY itm_x' }],
  ['a limit of zero minutes', { ...idleIn(-1000), limitMinutes: 0 }],
  ['a negative limit', { ...idleIn(-1000), limitMinutes: -2 }],
  ['a fractional limit', { ...idleIn(-1000), limitMinutes: 1.5 }],
]) {
  test(`${name} never lets go`, async (t) => {
    await stubDeck(t, () => ({ idle }));
    const { code, printed } = await waitAs('pilot', 0.01);
    assert.equal(code, 0);
    assert.match(printed, /NO REPLY after/);
    assert.doesNotMatch(printed, /LET GO/);
  });
}

test('a crew wait keeps its own deadline', async (t) => {
  const idle = idleIn(-1000);
  await stubDeck(t, () => ({ idle }));
  const { code, printed } = await waitAs('qa', 0.01);
  assert.equal(code, 0);
  assert.match(printed, /NO REPLY after/);
  assert.doesNotMatch(printed, /LET GO/);
});
