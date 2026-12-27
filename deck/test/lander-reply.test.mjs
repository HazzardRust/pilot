/**
 * landing-fixes S3 (spec 7; A4): a pilot's or a user's reply on a due gate2 ends a waiting lander's `deck_wait`, once.
 * Every test takes its own store; nothing spawns.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { EVENT } from '../../hooks/lib/deck-events.js';
import { registerSession, waitForReply } from '../client.mjs';
import { KIND_GATE2, SIGN_OFF } from '../items.mjs';
import { callTool, runTool } from '../server-tools.mjs';
import { announceChange } from '../server-wait.mjs';
import { readLander, writeLander } from '../store-landers.mjs';
import { noteDeck } from '../store-items.mjs';
import { repliesSince } from '../store-runs.mjs';
import { addReply, postItem } from '../store.mjs';
import { deckOnAPort, tempDeck, withTicket } from '../testUtils.mjs';

const ATTENTION = 'Needs attention: config.txt:2, 90 or 30; default 30, because it is the feature';
const iso = (ms) => new Date(ms).toISOString();

function aRepo(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-reply-repo-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, '.git'));
  return repo;
}

/** A gate2 the user has signed in `repo`, a lander record started after that press, and its `Needs attention:`, which lets the pilot answer. */
function aLanding(repo) {
  const evidence = withTicket({ pr: '#590', sha: '0305827' }, repo, 'yellow');
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, author: 'qa', ...evidence });
  addReply(gate.id, SIGN_OFF);
  tick();
  const startedAt = iso(Date.now());
  writeLander(repo, { pid: 4242, startedAt, lastMoveAt: startedAt, moveless: 0 });
  tick();
  say(gate, ATTENTION, 'pilot:pilot-lander');
  return gate;
}

/** Past the current millisecond, so the next stamp is strictly later than the last. */
function tick() {
  for (const past = Date.now(); Date.now() <= past;);
}

const say = (gate, text, author) => callTool('deck_reply', { id: gate.id, text, author }, { spawn: () => { throw new Error('nothing spawns'); }, env: {}, alive: () => true });

const asLander = (repo, timeout) => runTool('deck_wait', { author: 'pilot:pilot-lander', repo, since: repliesSince(0, Infinity).seq, timeout }, new AbortController().signal)
  .then((result) => JSON.parse(result.content[0].text));

test('a pilot reply ends the wait', async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aLanding(repo);
  const lastMoveAt = readLander(repo).lastMoveAt;

  const parked = asLander(repo, 20_000);
  const started = Date.now();
  say(gate, 'The user says: keep timeout 30.', 'pilot:pilot');
  announceChange('test');
  const page = await parked;

  assert.deepEqual(page.replied, [gate.id]);
  assert.ok(Date.now() - started < 1000, `at once (${Date.now() - started} ms)`);
  assert.equal(readLander(repo).lastMoveAt, lastMoveAt, 'a wait that wakes is no move');
});

test('through the client too', async (t) => {
  const base = await deckOnAPort(t);
  const before = process.env.PILOT_DECK_PORT;
  process.env.PILOT_DECK_PORT = new URL(base).port;
  const cwd = process.cwd();
  t.after(() => {
    process.chdir(cwd);
    if (before === undefined) delete process.env.PILOT_DECK_PORT;
    else process.env.PILOT_DECK_PORT = before;
  });
  const here = aRepo(t);
  process.chdir(here);
  // On the deck after the press that started it, as a lander is: its cursor is past that press.
  const gate = aLanding(here);
  const { repo } = await registerSession();

  let polls = 0;
  const result = await waitForReply({ author: 'pilot:pilot-lander', repo, timeout: 20_000 }, 50, (count) => {
    polls = count;
    if (count === 2) { say(gate, 'Keep timeout 30.', 'pilot:pilot'); announceChange('test'); }
  });

  assert.deepEqual(JSON.parse(result.content[0].text).replied, [gate.id]);
  assert.equal(polls, 2, 'the first poll after the reply handed the page back');
});

test('told once', async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aLanding(repo);
  say(gate, 'Keep timeout 30.', 'pilot:pilot');

  assert.deepEqual((await asLander(repo, 20)).replied, [gate.id]);
  assert.deepEqual((await asLander(repo, 20)).replied, [], 'told once');

  tick();
  addReply(gate.id, 'Make that 45.');
  assert.deepEqual((await asLander(repo, 20)).replied, [gate.id], 'a second reply wakes it again');
});

test("a user reply wakes it, the lander's own does not", async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aLanding(repo);
  say(gate, 'Resolving', 'pilot:pilot-lander');
  noteDeck(gate.id, EVENT.landerStopped, 'Needs attention: a line of the deck\'s own');
  assert.deepEqual((await asLander(repo, 20)).replied, []);

  addReply(gate.id, 'Keep timeout 30.');
  assert.deepEqual((await asLander(repo, 20)).replied, [gate.id]);
});

test('an old record works', async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aLanding(repo);
  assert.equal(readLander(repo).heardAt, undefined);
  addReply(gate.id, 'Keep timeout 30.');

  assert.deepEqual((await asLander(repo, 20)).replied, [gate.id]);
  assert.equal(typeof readLander(repo).heardAt, 'string');
});
