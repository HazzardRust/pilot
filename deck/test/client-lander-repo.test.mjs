/**
 * standing-lander S6 (spec 4, 5; L8): the lander is no run (`PILOT_DECK_NO_RUN`), so its client has no registered
 * repository to stamp on a `deck_post`; under `PILOT_LANDER=1` it stamps its working directory, the repository the
 * deck started it in, so its bodiless report is filled and its crew-handoff is found by the next start. A session that
 * is neither keeps posting with none. A deck of this test's own records each `/api/tool` body. Never port 4321.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { freePort, tempDeck } from '../testUtils.mjs';
import { PLUGIN_VERSION } from '../version.mjs';

let sessions = 0;

function withEnv(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const previous = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => (previous === undefined ? delete process.env[key] : (process.env[key] = previous)));
  }
}

async function aRecordingDeck(t) {
  tempDeck(t);
  const port = await freePort();
  withEnv(t, { PILOT_DECK_PORT: String(port) });
  const forwarded = [];
  const server = http.createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json');
    response.setHeader('connection', 'close');
    let body = '';
    for await (const chunk of request) body += chunk;
    if (request.url === '/api/health') return response.end(JSON.stringify({ ok: true, pid: 2 ** 22 + 1, version: PLUGIN_VERSION }));
    if (request.method === 'POST' && request.url === '/api/runs') assert.fail('a session the deck started registers no run');
    if (request.method === 'POST' && request.url === '/api/tool') {
      forwarded.push(JSON.parse(body).arguments);
      return response.end(JSON.stringify({ content: [{ type: 'text', text: '{"ok":true}' }] }));
    }
    response.writeHead(404).end(JSON.stringify({ error: 'not this deck' }));
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => (server.closeAllConnections(), server.close(() => resolve()))));
  const client = await import(`../client.mjs?lander-repo=${(sessions += 1)}`);
  await client.ensureOnTheDeck();
  return { client, forwarded };
}

const post = { params: { name: 'deck_post', arguments: { kind: 'report', ticket: 'itm_0123456789ab', repo: 'C:/elsewhere', author: 'pilot:pilot-lander' } } };

test("the lander's post carries the repository it was started in", async (t) => {
  withEnv(t, { PILOT_DECK_NO_RUN: '1', PILOT_LANDER: '1' });
  const { client, forwarded } = await aRecordingDeck(t);

  await client.deckToolHandler(post, {});

  assert.equal(forwarded[0].repo, process.cwd(), 'its working directory, never the repo the model named');
});

test('another session the deck started posts with no repository', async (t) => {
  withEnv(t, { PILOT_DECK_NO_RUN: '1', PILOT_LANDER: undefined });
  const { client, forwarded } = await aRecordingDeck(t);

  await client.deckToolHandler(post, {});

  assert.equal(forwarded[0].repo, undefined);
});
