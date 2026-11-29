/**
 * idle-listen S5 (spec 5, 6, 7; L5, L7): the look's `wake`. A let-go session's mod asks it every 30 s whether a
 * reply that would have woken the pilot's wait has come; the first poll after one answers `clear` once, by the `wx`
 * claim `wake-<id>`, drops the idle mark and writes a `woken` trace row. A typed prompt resolves the idle hand-off.
 * The reply itself is left untaken: the look reads `/api/record`, never `deck_read` with a repo, and marks nothing.
 * Every home is a scratch directory and the deck is a stub on a port the system hands out.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import './no-open.mjs';
import { listenIdleOf } from '../listen-idle.mjs';
import { idleOf, noteIdle } from '../run-claim.mjs';
import { look, main } from '../run-look.mjs';
import { isAuthorized } from '../server-wait.mjs';
import { ensureSecret, readSecret } from '../../hooks/lib/deck-secret.js';
import { traceFile } from '../../hooks/lib/wrapper-log.js';

const OURS = path.join(os.tmpdir(), 'pilot-wake-repo');
const PID = 4343;
const session = { ppid: PID };

/** A home of this test's own, with the deck secret a deck that has run once leaves. */
function scratchHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-wake-'));
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PILOT_DECK_PORT: process.env.PILOT_DECK_PORT };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  ensureSecret();
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  return path.join(home, '.claude', 'pilot-inbox', 'claims');
}

const anId = () => `itm_${crypto.randomBytes(6).toString('hex')}`;

/** An idle hand-off this session posted, as `pilot handoff --idle` leaves it. */
function letGo(claims) {
  const handoff = { id: anId(), kind: 'handoff', title: 'Handoff: idle', repo: OURS, postedAt: new Date().toISOString(), replies: [] };
  fs.mkdirSync(claims, { recursive: true });
  fs.writeFileSync(path.join(claims, `posted-${PID}.stamp`), handoff.id);
  noteIdle(handoff.id);
  return handoff;
}

/** A guarded deck: `deck_read`, `deck_resolve` and `GET /api/record` answering `idle.wakes`. Requests land in `calls`. */
async function deckHolding(t, items, wakes) {
  const calls = [];
  const send = (response, body) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  };
  const server = http.createServer((request, response) => {
    if (!isAuthorized(request, readSecret())) {
      response.writeHead(401);
      return response.end();
    }
    let text = '';
    request.on('data', (chunk) => { text += chunk; });
    request.on('end', () => {
      const body = text ? JSON.parse(text) : null;
      const [route, query = ''] = request.url.split('?');
      calls.push({ method: request.method, route, query, name: body?.name, args: body?.arguments });
      if (request.method === 'POST' && route === '/api/tool' && body?.name === 'deck_read') {
        return send(response, { content: [{ type: 'text', text: JSON.stringify({ items }) }] });
      }
      if (request.method === 'POST' && route === '/api/tool' && body?.name === 'deck_resolve') {
        const item = items.find((candidate) => candidate.id === body.arguments.id);
        if (item) item.resolvedAt = new Date().toISOString();
        return send(response, { content: [{ type: 'text', text: 'closed' }] });
      }
      if (request.method === 'GET' && route === '/api/record') return send(response, { idle: { idle: true, wakes } });
      response.writeHead(404);
      return response.end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  process.env.PILOT_DECK_PORT = String(server.address().port);
  return calls;
}

const traceRows = () => {
  try {
    return fs.readFileSync(traceFile(), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  } catch {
    return [];
  }
};

test('a reply wakes once', async (t) => {
  const claims = scratchHome(t);
  const handoff = letGo(claims);
  const chat = { id: anId(), kind: 'chat', repo: OURS };
  const calls = await deckHolding(t, [handoff, chat], [chat.id]);

  const first = await look('wake', { repo: OURS, id: handoff.id }, session);
  const second = await look('wake', { repo: OURS, id: handoff.id }, session);

  assert.deepEqual(first, { act: 'clear', id: handoff.id });
  assert.equal(second.act, 'none', 'two polls over one reply make one wake');
  assert.ok(fs.existsSync(path.join(claims, `wake-${handoff.id}.claim`)), 'the wake is claimed');
  assert.equal(idleOf(handoff.id), false, 'the idle mark is dropped, so the lane picks the hand-off up');
  assert.deepEqual(traceRows().map((row) => [row.step, row.item]), [['woken', handoff.id]]);
  assert.equal(calls.some(({ name, args }) => name === 'deck_read' && args?.repo !== undefined), false, 'no read names a repo, so nothing is marked delivered');
});

test('no waking reply, another session or a closed hand-off clears nothing', async (t) => {
  const claims = scratchHome(t);
  const handoff = letGo(claims);
  await deckHolding(t, [handoff], []);

  assert.equal((await look('wake', { repo: OURS, id: handoff.id }, session)).act, 'none', 'no reply yet');
  assert.equal((await look('wake', { repo: OURS, id: handoff.id }, { ppid: PID + 1 })).act, 'gone', "another session's hand-off");
  handoff.resolvedAt = new Date().toISOString();
  assert.equal((await look('wake', { repo: OURS, id: handoff.id }, session)).act, 'gone', 'the hand-off was closed');
  assert.equal(fs.existsSync(path.join(claims, `wake-${handoff.id}.claim`)), false, 'no wake claimed');
  assert.equal(idleOf(handoff.id), true, 'still let go');
});

test('a typed prompt resolves the idle hand-off', async (t) => {
  const claims = scratchHome(t);
  const handoff = letGo(claims);
  const calls = await deckHolding(t, [handoff], []);

  const outcome = await look('wake', { repo: OURS, id: handoff.id, typed: true }, session);

  assert.deepEqual(outcome, { act: 'gone', why: `${handoff.id} was taken by a typed prompt` });
  const resolve = calls.find(({ name }) => name === 'deck_resolve');
  assert.deepEqual(resolve?.args, { id: handoff.id, resolution: 'taken by a typed prompt' });
  assert.equal(idleOf(handoff.id), false, 'the idle mark is dropped');
  assert.equal((await look('wake', { repo: OURS, id: handoff.id }, session)).act, 'gone', 'a later poll finds it closed');
});

test('a typed prompt just behind a won wake still resolves the hand-off', async (t) => {
  const claims = scratchHome(t);
  const handoff = letGo(claims);
  const chat = { id: anId(), kind: 'chat', repo: OURS };
  const calls = await deckHolding(t, [handoff, chat], [chat.id]);

  assert.equal((await look('wake', { repo: OURS, id: handoff.id }, session)).act, 'clear', 'the poll wins the wake');
  const typed = await look('wake', { repo: OURS, id: handoff.id, typed: true }, session);

  assert.equal(typed.act, 'gone');
  assert.equal(calls.filter(({ name }) => name === 'deck_resolve').length, 1, 'resolved, so no lane picks it up later');
});

test('the CLI takes wake --id and wake --id --typed, and nothing else', async () => {
  const id = 'itm_0123456789ab';
  for (const argv of [['wake'], ['wake', '--typed'], ['wake', '--id', id, '--typed', 'yes'], ['wake', '--id', id, '--why', 'refused'], ['turn', '--typed']]) {
    const lines = [];
    assert.equal(await main(argv, { out: (line) => lines.push(line) }), 2, argv.join(' '));
    assert.deepEqual(lines, []);
  }
});

test('a live context starts none: a reply already taken is no wake', () => {
  const handoff = { id: anId(), kind: 'handoff', repo: OURS, postedAt: '2026-11-29T10:00:00.000Z' };
  const reply = (over) => ({ itemId: 'itm_chat', repo: OURS, from: 'user', open: true, repliedAt: '2026-11-29T10:05:00.000Z', ...over });
  const asked = (wakes, items = [handoff]) => listenIdleOf(items, OURS, Date.parse('2026-11-29T10:06:00.000Z'), { limitMs: 60_000, live: false, wakes }).wakes;

  assert.deepEqual(asked([reply()]), ['itm_chat'], 'an untaken reply after the idle hand-off wakes');
  assert.deepEqual(asked([reply({ deliveredAt: '2026-11-29T10:05:01.000Z' })]), [], 'a reply the live wait took');
  assert.deepEqual(asked([reply({ repliedAt: '2026-11-29T09:59:00.000Z' })]), [], 'a reply from before the let-go');
  assert.deepEqual(asked([reply({ repo: path.join(os.tmpdir(), 'elsewhere') })]), [], "another repository's reply");
  assert.deepEqual(asked([reply()], []), [], 'no open hand-off, no let-go');
  assert.deepEqual(asked(undefined), [], 'no replies given');
  assert.deepEqual(listenIdleOf([handoff], OURS, 0, { limitMs: 60_000, live: true, wakes: [reply()] }).wakes, [], 'a live repository wakes nothing');
});
