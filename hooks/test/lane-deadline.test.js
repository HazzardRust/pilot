#!/usr/bin/env node
/**
 * pins-remeasured S2 (spec 3; L4; A2, A5): the session-start lane against the worst path, a deck that comes up
 * late and answers slowly. The host stops the hook at 5 s, so the lane deadline is 4.5 s from its start: past it
 * no deck call waits, and the lane delivers what it has, the hand-off first.
 *
 * The fake deck is a real socket on a port and the clock is the wall clock (no fake timers): the port refuses
 * until 2.9 s after the lane starts, then every call is answered 1.4 s after it arrives.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const deck = require('../lib/deck.js');
const lane = require('../session-handoff.js');

const LISTENS_AT_MS = 2900;
const ANSWERS_AFTER_MS = 1400;
/** What the in-process lane may run past its deadline: timer slack and the local writes after the last deck call. */
const SLACK_MS = 100;

const HANDOFF_ID = 'itm_5100de0d11e0';

/** A home and a repository of this test's own, so every claim and audit file is the test's; env restored after. */
function scratch(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-s2-deadline-home-'));
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-s2-deadline-repo-'));
  const before = {
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    PILOT_DECK_PORT: process.env.PILOT_DECK_PORT,
    CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR,
  };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  delete process.env.CLAUDE_PROJECT_DIR;
  t.after(function () {
    deck.setDeadline(undefined); // module state: a deadline left set would bound the next test's every call
    for (const name of Object.keys(before)) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(repo, { recursive: true, force: true });
  });
  return repo;
}

/** A port nothing listens on yet, so a connection to it is refused until the fake deck takes it. */
async function freePort() {
  const probe = net.createServer();
  await new Promise(function (resolve) { probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port;
  await new Promise(function (resolve) { probe.close(resolve); });
  return port;
}

/**
 * The late, slow deck: listens `LISTENS_AT_MS` after now, then answers every call `ANSWERS_AFTER_MS` after it
 * arrives. `deck_read` hands back one open hand-off for `repo`; `/api/record` and `/api/runs` say nothing live.
 */
async function aLateSlowDeck(t, repo, listensAtMs = LISTENS_AT_MS, answersAfterMs = ANSWERS_AFTER_MS) {
  const port = await freePort();
  process.env.PILOT_DECK_PORT = String(port);
  const item = { id: HANDOFF_ID, kind: 'handoff', title: 'Handoff', body: 'Stash at docs/x.md.', repo: repo };
  const timers = new Set();
  const server = http.createServer(function (request, response) {
    let raw = '';
    request.setEncoding('utf8');
    request.on('data', function (chunk) { raw += chunk; });
    request.on('end', function () {
      const timer = setTimeout(function () {
        timers.delete(timer);
        response.writeHead(200, { 'content-type': 'application/json' });
        if (request.method === 'GET' && request.url.startsWith('/api/runs')) return response.end(JSON.stringify({ runs: [] }));
        if (request.method === 'GET') return response.end(JSON.stringify({ record: null, yellow: null, lanes: null, owed: null }));
        const text = JSON.stringify({ url: 'http://127.0.0.1:0', seq: 1, total: 1, items: [item] });
        response.end(JSON.stringify({ content: [{ type: 'text', text: text }] }));
      }, answersAfterMs);
      timers.add(timer);
    });
  });
  const listening = setTimeout(function () { server.listen(port, '127.0.0.1'); }, listensAtMs);
  t.after(function () {
    clearTimeout(listening);
    for (const timer of timers) clearTimeout(timer);
    if (!server.listening) return undefined;
    server.closeAllConnections();
    return new Promise(function (resolve) { server.close(resolve); });
  });
}

function starting(repo) {
  return {
    session_id: '2600840c-2a13-45b7-87fc-0000000000d2',
    transcript_path: path.join(os.tmpdir(), 'transcript.jsonl'),
    cwd: repo,
    hook_event_name: 'SessionStart',
    source: 'clear',
  };
}

/** The lane run as `main` runs it: the deadline set at its start, the wall clock read around it. */
async function aTimedStart(repo) {
  const start = performance.now();
  deck.setDeadline(start + lane.LANE_DEADLINE_MS);
  const result = await lane.run(starting(repo));
  return { result: result, ms: performance.now() - start };
}

/**
 * Spec 3's bar: a claimed hand-off is delivered, not that it is always claimed. A deck_read the deadline cuts makes
 * `run` return null (it reads as no deck), so null and an empty `claimed` are the same open hand-off.
 */
function assertClaimedIsDelivered(result, ms) {
  if (result && result.claimed.length > 0) {
    assert.deepStrictEqual(result.claimed, [lane.claimFor(HANDOFF_ID)], 'what it claimed is the hand-off');
    assert.ok(
      result.payload.hookSpecificOutput.additionalContext.includes('--- end ' + HANDOFF_ID + ' ---'),
      'a claimed hand-off carries its payload'
    );
  } else {
    assert.ok(!deck.claimed(lane.claimFor(HANDOFF_ID)), 'an unclaimed hand-off leaves no claim file, so it stays open');
  }
  assert.ok(ms <= lane.LANE_DEADLINE_MS + SLACK_MS, 'and before the deadline: ' + Math.round(ms) + ' ms');
}

test('a hand-off the slow path claims is delivered, and one it does not claim stays open', async function (t) {
  const repo = scratch(t);
  await aLateSlowDeck(t, repo);

  const { result, ms } = await aTimedStart(repo);

  // The first accepted deck_read lands near 3.0 s and its answer near 4.4 s, 100 ms inside the lane deadline, so on
  // a loaded machine the answer is cut: nothing is claimed and the hand-off waits for the next start.
  assertClaimedIsDelivered(result, ms);
});

test('a deck_read the deadline cuts leaves the hand-off open', async function (t) {
  const repo = scratch(t);
  await aLateSlowDeck(t, repo, LISTENS_AT_MS, 2000); // the read's answer lands near 4.9 s, past the deadline

  const { result, ms } = await aTimedStart(repo);

  assert.strictEqual(result, null, 'a cut read says nothing');
  assertClaimedIsDelivered(result, ms);
});

test('a hand-off is claimed and delivered when the deck has margin', async function (t) {
  const repo = scratch(t);
  await aLateSlowDeck(t, repo, 1000, 500); // about 3 s inside the deadline, so load cannot cut the answer

  const { result, ms } = await aTimedStart(repo);

  assert.ok(result, 'the lane said something (settled at ' + Math.round(ms) + ' ms)');
  assert.deepStrictEqual(result.claimed, [lane.claimFor(HANDOFF_ID)], 'the hand-off is claimed');
  assert.ok(
    result.payload.hookSpecificOutput.additionalContext.includes('--- end ' + HANDOFF_ID + ' ---'),
    'its payload carries the hand-off'
  );
});

test('past the deadline a request is never sent', async function (t) {
  scratch(t);
  // Nothing listens on the port, so a request that was sent would come back ECONNREFUSED.
  process.env.PILOT_DECK_PORT = String(await freePort());
  deck.setDeadline(performance.now() - 1);
  await assert.rejects(deck.health(), { code: 'ETIMEDOUT', message: /not asked/ });
});

// The timeout turns a request that the trickle holds open for good into a failure, not a hung suite.
test('a deck that trickles bytes cannot stretch a request past the deadline', { timeout: 5000 }, async function (t) {
  scratch(t);
  // Headers at once, then a byte every 200 ms: each byte resets the socket's idle timeout, never the deadline.
  const server = http.createServer(function (request, response) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.write(' ');
    const drip = setInterval(function () { response.write(' '); }, 200);
    response.on('close', function () { clearInterval(drip); });
  });
  await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve); });
  t.after(function () {
    server.closeAllConnections();
    return new Promise(function (resolve) { server.close(resolve); });
  });
  process.env.PILOT_DECK_PORT = String(server.address().port);

  const start = performance.now();
  deck.setDeadline(start + 700);
  await assert.rejects(deck.health(), { code: 'ETIMEDOUT' });
  const ms = performance.now() - start;
  assert.ok(ms < 1400, 'ended by the 700 ms deadline, not after the trickle: ' + Math.round(ms) + ' ms');
});
