/**
 * author-passthrough S1 (spec 1b): an MCP deck call with no author reaches the daemon as `""`.
 *
 * The author hook now hands a call back untouched when the author it carries already is the
 * caller's `agent_type` (spec 1), and a main session that names none has nothing stamped. So the
 * stdio client's MCP handler fills `author: ""` where the arguments lack one, and the daemon reads
 * the same empty author it always did. A deck of this test's own records every `/api/tool` body.
 * Never port 4321: this machine runs a deck the user is working on.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { freePort, tempDeck } from '../testUtils.mjs';
import { PLUGIN_VERSION } from '../version.mjs';

let sessions = 0;

/** A current deck on a free port that answers health and the register, and records each tool call's arguments. */
async function aRecordingDeck(t) {
  tempDeck(t);
  const port = await freePort();
  const previous = process.env.PILOT_DECK_PORT;
  process.env.PILOT_DECK_PORT = String(port);
  t.after(() => {
    if (previous === undefined) delete process.env.PILOT_DECK_PORT;
    else process.env.PILOT_DECK_PORT = previous;
  });

  const forwarded = [];
  const server = http.createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json');
    response.setHeader('connection', 'close');
    let body = '';
    for await (const chunk of request) body += chunk;
    if (request.url === '/api/health') return response.end(JSON.stringify({ ok: true, pid: 2 ** 22 + 1, version: PLUGIN_VERSION }));
    if (request.method === 'POST' && request.url === '/api/runs') {
      return response.end(JSON.stringify({ run: { id: 'r1', repo: process.cwd() }, seq: 0 }));
    }
    if (request.method === 'POST' && request.url === '/api/tool') {
      forwarded.push(JSON.parse(body).arguments);
      return response.end(JSON.stringify({ content: [{ type: 'text', text: '{"ok":true}' }] }));
    }
    response.writeHead(404).end(JSON.stringify({ error: 'not this deck' }));
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => (server.closeAllConnections(), server.close(() => resolve()))));

  const client = await import(`../client.mjs?author=${(sessions += 1)}`);
  return { client, forwarded };
}

const call = (name, args) => ({ params: { name, arguments: args } });

test('an MCP call with no author reaches the daemon as the empty author', async (t) => {
  const { client, forwarded } = await aRecordingDeck(t);

  const result = await client.deckToolHandler(call('deck_reply', { id: 'itm_1', text: 'hi' }), {});

  assert.notEqual(result.isError, true, result.content?.[0]?.text);
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].author, '');
});

test('an MCP call that names an author is forwarded with it unchanged', async (t) => {
  const { client, forwarded } = await aRecordingDeck(t);

  await client.deckToolHandler(call('deck_reply', { id: 'itm_1', text: 'hi', author: 'pilot:pilot-qa' }), {});

  assert.equal(forwarded[0].author, 'pilot:pilot-qa');
});

test("a deck_post carries the session's own run, never the agent's run or tokens (status-line-truth S6)", async (t) => {
  const { client, forwarded } = await aRecordingDeck(t);
  await client.ensureOnTheDeck();

  await client.deckToolHandler(call('deck_post', { kind: 'handoff', title: 't', body: 'b', run: 'r-forged', tokens: 1, repo: 'C:/elsewhere' }), {});

  assert.equal(forwarded[0].run, 'r1', 'the registered run, so the posted row reads its session');
  assert.equal(forwarded[0].tokens, undefined);
  assert.equal(forwarded[0].repo, process.cwd());
});

test('an MCP call with no arguments at all still names the empty author', async (t) => {
  const { client, forwarded } = await aRecordingDeck(t);

  await client.deckToolHandler(call('deck_read', undefined), {});

  assert.equal(forwarded[0].author, '');
});
