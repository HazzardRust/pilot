/**
 * deck-message-events S7, spec 8; A13; E19, E20: `pilot wait` says when a lane refusal it printed has
 * cleared, once, and says it was the pause when the deck is paused. A Resume with work in a lane ends the wait (F10).
 *
 * Each test runs `wait` against a stand-in deck on an ephemeral port, never 4321, which answers one
 * lane record per read and then repeats the last.
 */

import './no-open.mjs';
import '../testUtils.mjs'; // the suite home and its deck secret, never the user's

import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { wait } = await import('../wait.mjs');

const REPO = path.resolve('D:/work/pilot');
const TAKE = 'planning lane empty; itm_aaaaaaaaaaaa is queued — deck_ticket take it first';
const HELD = 'concluding lane empty; itm_bbbbbbbbbbbb is queued — deck_ticket take it first';

/** What a wait prints when its successive lane reads are `lanes`. */
async function waitOver(t, lanes) {
  let reads = 0;
  const server = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      if (request.url.startsWith('/api/record?')) {
        return response.end(JSON.stringify({ lanes: lanes[Math.min(reads++, lanes.length - 1)] }));
      }
      response.end(request.method === 'GET' ? '{"runs":[]}' : JSON.stringify({ content: [{ type: 'text', text: '{"items":[]}' }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  process.env.PILOT_DECK_PORT = String(server.address().port);
  const said = [];
  const code = await wait({ env: {}, repo: REPO, kind: 'pilot', timeoutMinutes: 0.01, pollMs: 20, say: (line) => said.push(line), warn: (line) => said.push(line) });
  assert.equal(code, 0);
  assert.ok(reads >= lanes.length, `every record was read: ${reads} of ${lanes.length}`);
  return said.join('');
}

const clears = (printed) => printed.split('\n').filter((line) => line.startsWith('lanes clear'));

test('a cleared block is said once, naming what it was', async (t) => {
  const printed = await waitOver(t, [{ refusal: TAKE }, { refusal: null }, { refusal: null }]);
  assert.deepEqual(clears(printed), [`lanes clear (was: ${TAKE})`]);
});

test('a pause says why', async (t) => {
  const printed = await waitOver(t, [{ refusal: TAKE }, { refusal: null, paused: true }]);
  assert.deepEqual(clears(printed), ['lanes clear (deck paused)']);
});

test('a changed block is not a clear', async (t) => {
  const printed = await waitOver(t, [{ refusal: TAKE }, { refusal: HELD }]);
  assert.match(printed, new RegExp(`^${HELD}$`, 'm'));
  assert.deepEqual(clears(printed), []);
});

test('a wait that printed no refusal says no clear', async (t) => {
  const printed = await waitOver(t, [{ refusal: null }, { refusal: null, paused: true }]);
  assert.deepEqual(clears(printed), []);
});

test('a block that returns and clears again is said again', async (t) => {
  const printed = await waitOver(t, [{ refusal: TAKE }, { refusal: null }, { refusal: TAKE }, { refusal: null }]);
  assert.equal(clears(printed).length, 2);
});

test('a Resume with a ticket queued ends the wait, naming it', async (t) => {
  const printed = await waitOver(t, [{ refusal: null, paused: true }, { refusal: TAKE }]);
  assert.ok(printed.endsWith(`${TAKE}\nRESUMED: the deck is no longer paused\n`), printed);
});

test('a Resume with nothing queued, or a queue with no pause before it, ends no wait', async (t) => {
  const resumed = await waitOver(t, [{ refusal: null, paused: true }, { refusal: null }]);
  const neverPaused = await waitOver(t, [{ refusal: null }, { refusal: TAKE }]);
  for (const printed of [resumed, neverPaused]) {
    assert.match(printed, /^NO REPLY/m);
    assert.doesNotMatch(printed, /RESUMED/);
  }
});
