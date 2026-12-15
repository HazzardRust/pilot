/**
 * `pilot handoff --idle` (idle-listen spec 1, 3; L4, L9): at `LET GO` the pilot posts one idle hand-off a new
 * context can start from, with no run record to land, and refuses while a run is live or before the let-go time.
 *
 * Every case runs against a stub deck on a port the operating system hands out, never the real deck: a live
 * hand-off mod watching a real repository would act on a real `handoff` item.
 */

// A home of this process's own, so every stamp below lands in a directory that goes away.
import './lib/fake-home.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { isAuthorized } from '../../deck/server-wait.mjs';
import { isIdleHandoff, markIdleHandoff, postedFile, unmarkIdleHandoff } from '../../deck/run-claim.mjs';
import { ensureSecret, readSecret } from '../../hooks/lib/deck-secret.js';

ensureSecret();

const { handoff, main } = await import('../handoff.mjs');

const ITEM = 'itm_0123456789ab';

/** A directory outside any repository, so the record is asked for it as it is. */
function scratchDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-handoff-idle-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A deck that serves `served` on `/api/record` and remembers every post. */
async function stubDeck(t, served) {
  const posts = [];
  const server = http.createServer((request, response) => {
    if (!isAuthorized(request, readSecret())) {
      response.statusCode = 401;
      return response.end(JSON.stringify({ error: 'the deck wants its secret' }));
    }
    let raw = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => { raw += chunk; });
    request.on('end', () => {
      const url = new URL(request.url, 'http://127.0.0.1');
      response.setHeader('content-type', 'application/json');
      if (request.method === 'GET' && url.pathname === '/api/record') return response.end(JSON.stringify(served));
      if (request.method === 'POST' && url.pathname === '/api/tool') {
        posts.push(JSON.parse(raw));
        return response.end(JSON.stringify({ content: [{ type: 'text', text: `Posted ${ITEM} to the deck.` }] }));
      }
      response.statusCode = 404;
      return response.end('{}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const before = process.env.PILOT_DECK_PORT;
  process.env.PILOT_DECK_PORT = String(server.address().port);
  t.after(() => {
    if (before === undefined) delete process.env.PILOT_DECK_PORT;
    else process.env.PILOT_DECK_PORT = before;
    server.close();
  });
  return { posts };
}

const LANES = { planning: 'Planning: none', concluding: 'Concluding: none', coPilot: 'Co-pilot: none' };
const OWED = [
  { id: 'itm_aaaaaaaaaaaa', why: 'promised', line: 'the pilot said it would post the plan' },
  { id: 'itm_bbbbbbbbbbbb', why: 'report owed', line: 'QA reported, no answer yet' },
];
const past = (ms) => new Date(Date.now() - ms).toISOString();
const future = (ms) => new Date(Date.now() + ms).toISOString();
const env = { CLAUDE_PID: '6161' };

test('an idle hand-off carries the open threads (spec 3)', async (t) => {
  const deck = await stubDeck(t, {
    record: null,
    owed: OWED,
    lanes: LANES,
    idle: { idle: true, since: past(61 * 60_000), letGoAt: past(60_000), limitMinutes: 60 },
  });

  const result = await handoff({ cwd: scratchDir(t), env, idle: true, version: '2.1.326' });

  assert.equal(result.ok, true, result.line);
  assert.equal(deck.posts.length, 1, 'one item');
  const [{ name, arguments: args }] = deck.posts;
  assert.equal(name, 'deck_post');
  assert.equal(args.kind, 'handoff');
  assert.equal(args.title, 'Handoff: idle let-go');
  for (const thread of OWED) assert.ok(args.body.includes(`Owed: ${thread.id} ${thread.why}: ${thread.line}`), `${thread.id} rides the body`);
  for (const line of Object.values(LANES)) assert.ok(args.body.includes(line), `the lane line ${line} rides the body`);
  assert.equal(isIdleHandoff(ITEM), true, 'the hand-off is marked idle');
  assert.equal(fs.readFileSync(postedFile(6161), 'utf8'), ITEM, 'the posted stamp is written as today');
  assert.match(result.line, new RegExp(`posted ${ITEM}`));
});

test('an idle hand-off with no owed threads promises none', async (t) => {
  for (const owed of [[], [{ id: 'itm_eeee99990000', why: 'held', line: 'B' }]]) {
    const deck = await stubDeck(t, { record: null, owed, lanes: LANES, idle: { idle: true, since: past(61 * 60_000), letGoAt: past(60_000), limitMinutes: 60 } });

    const result = await handoff({ cwd: scratchDir(t), env, idle: true, version: '2.1.326' });

    assert.equal(result.ok, true, result.line);
    assert.doesNotMatch(deck.posts[0].arguments.body, /threads below/, `owed ${owed.length}`);
  }
});

test('a live run refuses, and nothing is posted (L9)', async (t) => {
  const deck = await stubDeck(t, { record: { slug: 'x' }, owed: [], lanes: LANES, idle: { idle: false, since: past(1000), letGoAt: null, limitMinutes: 60 } });

  const result = await handoff({ cwd: scratchDir(t), env, idle: true, version: '2.1.326' });

  assert.equal(result.ok, false);
  assert.match(result.line, /^NOT handed off: a run is live/);
  assert.equal(deck.posts.length, 0);
});

test('before the let-go time refuses, and nothing is posted (L9)', async (t) => {
  const letGoAt = future(30 * 60_000);
  const deck = await stubDeck(t, { record: null, owed: [], lanes: LANES, idle: { idle: true, since: past(30 * 60_000), letGoAt, limitMinutes: 60 } });

  const result = await handoff({ cwd: scratchDir(t), env, idle: true, version: '2.1.326' });

  assert.equal(result.ok, false);
  assert.equal(result.line.startsWith(`NOT handed off: idle until ${letGoAt}`), true, result.line);
  assert.equal(deck.posts.length, 0);
});

test('a deck that sends no idle state refuses rather than letting go unvouched', async (t) => {
  const deck = await stubDeck(t, { record: null, owed: [], lanes: LANES });

  const result = await handoff({ cwd: scratchDir(t), env, idle: true, version: '2.1.326' });

  assert.equal(result.ok, false);
  assert.match(result.line, /^NOT handed off: the deck sent no idle state/);
  assert.equal(deck.posts.length, 0);
});

test('an idle state with no let-go time refuses, as the wait prints no LET GO without one', async (t) => {
  const deck = await stubDeck(t, { record: null, owed: [], lanes: LANES, idle: { idle: true, since: null, letGoAt: null, limitMinutes: 60 } });

  const result = await handoff({ cwd: scratchDir(t), env, idle: true, version: '2.1.326' });

  assert.equal(result.ok, false);
  assert.match(result.line, /^NOT handed off: the deck sent no let-go time/);
  assert.equal(deck.posts.length, 0);
});

test('an idle mark is cleared, and clearing a gone one is no error', () => {
  const id = 'itm_feedfeedfeed';
  markIdleHandoff(id);
  assert.equal(isIdleHandoff(id), true);
  unmarkIdleHandoff(id);
  assert.equal(isIdleHandoff(id), false);
  assert.doesNotThrow(() => unmarkIdleHandoff(id));
});

test('an unanswered thread still refuses an idle hand-off (the refusal stands)', async (t) => {
  const deck = await stubDeck(t, {
    record: null,
    owed: [{ id: 'itm_cccccccccccc', why: 'unanswered', line: 'the user asked' }],
    lanes: LANES,
    idle: { idle: true, since: past(61 * 60_000), letGoAt: past(60_000), limitMinutes: 60 },
  });

  const result = await handoff({ cwd: scratchDir(t), env, idle: true, version: '2.1.326' });

  assert.equal(result.ok, false);
  assert.match(result.line, /unanswered: itm_cccccccccccc/);
  assert.equal(deck.posts.length, 0);
});

test('`--idle` is an argument the command takes', async (t) => {
  const deck = await stubDeck(t, { record: null, owed: [], lanes: LANES, idle: { idle: false, since: null, letGoAt: null, limitMinutes: 60 } });
  const written = [];
  t.mock.method(process.stdout, 'write', (chunk) => { written.push(String(chunk)); return true; });

  const code = await main(['--idle']);

  t.mock.restoreAll();
  assert.equal(code, 1);
  // The test runner's own frames share stdout with the command, so only the command's line is read.
  assert.ok(written.some((chunk) => chunk.startsWith('NOT handed off: a run is live')), 'the refusal is printed');
  assert.equal(deck.posts.length, 0);
});
