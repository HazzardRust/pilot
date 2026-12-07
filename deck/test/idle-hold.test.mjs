/**
 * idle-nag-wait S1, spec 1-4, 6; L1-L5, A1, A3.
 *
 * A running gate or CI wait holds the crew seen in its repository: while its gate hold is open `crewSeenAt` reads now,
 * up to the hold cap, and its release (the command's end, or its death) starts the 20-minute idle clock. The deck tests
 * mock the clock; the hold client's run against a real deck on an ephemeral port, from child processes of their own.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { CREW_HOLD_MAX_MS, crewSeenAt, forgetAgents, holdCrewSeen, noteAgent } from '../agents.mjs';
import { KIND_TICKET, messagesOf } from '../items.mjs';
import { armIdle } from '../server-wait.mjs';
import { listItems, setCoPilot } from '../store.mjs';
import { deckOnAPort, freePort, postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';
import { main as checksMain } from '../../scripts/checks-cli.mjs';
import { runTests } from '../../scripts/integrate.mjs';

const REPO = path.resolve('D:/work/idle-hold');
const MIN = 60_000;
const START = Date.parse('2026-12-01T09:00:00Z');
const CLIENT = pathToFileURL(path.resolve(import.meta.dirname, '../../scripts/crew-hold.mjs')).href;

const stored = (id) => listItems().find((item) => item.id === id);
const idleLines = (id) => messagesOf(stored(id)).filter((line) => line.from === 'deck' && line.text.startsWith('Idle '));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A store of the test's own, the clock at START, and the daemon just started there. */
function mockedDeck(t) {
  tempDeck(t);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: START });
  forgetAgents();
  t.after(forgetAgents);
}

/** A real deck on an ephemeral port behind its store's secret, the roster just started, and the port a child reaches. */
async function liveDeck(t) {
  const base = await deckOnAPort(t, { secret: undefined });
  forgetAgents();
  t.after(forgetAgents);
  await sleep(20); // the start is in the past, so an open hold reads later than it
  return base;
}

/** A child's environment: this deck's store and port, and outside the suite's gate (the client holds nothing inside it). */
function childEnv(port) {
  const { PILOT_GATE_HOME_STORE: _store, ...env } = process.env;
  return { ...env, PILOT_DECK_PORT: String(port) };
}

/** Polls `holds` until it is true or `ms` pass; answers whether it held. */
async function within(ms, holds) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (holds()) return true;
    await sleep(10);
  }
  return holds();
}

const heldNow = () => Date.now() - crewSeenAt(REPO) < 5;

test('an open hold keeps the nag quiet and its end starts the clock', (t) => {
  mockedDeck(t);
  const ticket = postStored({ kind: KIND_TICKET, title: 'held', body: shapedTicketBody('held'), repo: REPO, sliceCount: 3, state: 'yellow' });
  setCoPilot(ticket.id, true);
  noteAgent({ agentId: 'crew1', agentType: 'pilot:pilot-implementer', cwd: REPO });
  t.mock.timers.tick(25 * MIN); // the heartbeat's own episode is nagged at 20 min, before the hold
  const before = idleLines(ticket.id).length;

  const release = holdCrewSeen(REPO);
  armIdle();
  t.mock.timers.tick(60 * MIN);
  assert.equal(idleLines(ticket.id).length, before, 'no Idle line in an hour of an open hold');

  release();
  release(); // idempotent
  t.mock.timers.tick(20 * MIN - 1);
  assert.equal(idleLines(ticket.id).length, before, 'none before 20 min past the release');
  t.mock.timers.tick(1);
  assert.equal(idleLines(ticket.id).length, before + 1, 'one at 20 min past the release');
});

test('a hold counts for at most the cap', (t) => {
  mockedDeck(t);
  assert.equal(CREW_HOLD_MAX_MS, 60 * MIN);
  const release = holdCrewSeen(REPO);
  t.mock.timers.tick(30 * MIN);
  assert.equal(crewSeenAt(REPO), START + 30 * MIN, 'an open hold reads now');
  t.mock.timers.tick(31 * MIN);
  assert.equal(crewSeenAt(REPO), START + 60 * MIN, 'past the cap it reads start + cap');
  release();
  assert.equal(crewSeenAt(REPO), START + 60 * MIN, 'its release sees the crew at start + cap');
});

test('a killed command releases its hold', async (t) => {
  const base = await liveDeck(t);
  const script = `import { holdCrew } from ${JSON.stringify(CLIENT)}; holdCrew(process.argv[1]); setInterval(() => {}, 60_000);`;
  const command = spawn(process.execPath, ['--input-type=module', '-e', script, REPO], { env: childEnv(new URL(base).port), stdio: 'ignore', windowsHide: true });
  t.after(() => command.kill());

  assert.ok(await within(10_000, heldNow), 'the running command holds the crew seen');
  command.kill();
  const killedAt = Date.now();
  assert.ok(await within(2_000, () => !heldNow()), 'released within 2 s of the kill');
  const released = crewSeenAt(REPO);
  assert.ok(released >= killedAt && released - killedAt < 2_000, `released at ${released - killedAt} ms after the kill`);
  await sleep(100);
  assert.equal(crewSeenAt(REPO), released, 'crewSeenAt stays the release moment');
});

test('no deck, no change', async (t) => {
  tempDeck(t);
  const port = await freePort();
  const script = `import { holdCrew } from ${JSON.stringify(CLIENT)};
const started = performance.now();
holdCrew(process.argv[1]);
process.stdout.write(String(performance.now() - started));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script, REPO], { env: childEnv(port), encoding: 'utf8', timeout: 15_000, windowsHide: true });
  assert.equal(run.error, undefined, 'the parent exits on its own, never killed by the timeout');
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '', 'nothing thrown or printed');
  assert.ok(Number(run.stdout) < 1_000, `holdCrew returned in ${run.stdout} ms`);
});

test('checks and gates hold', async (t) => {
  const opened = [];
  const hold = (cwd) => {
    const entry = { cwd, released: 0 };
    opened.push(entry);
    return () => { entry.released += 1; };
  };
  let asked = 0;
  const host = { checks: () => (asked++ < 2 ? [{ name: 'test', outcome: 'pending' }] : [{ name: 'test', outcome: 'pass' }]) };
  const git = (args) => (args[0] === 'rev-parse' ? '5fef2ab0123456789abcdef0123456789abcdef0' : '');
  let at = 0;
  const clock = { now: () => at, sleep: async (ms) => { at += ms; } };
  t.mock.method(process.stdout, 'write', () => true);

  assert.equal(await checksMain(['--wait', '5'], { cwd: REPO, host, git, hold, ...clock }), 0);
  assert.deepEqual(opened, [{ cwd: REPO, released: 1 }], 'one hold for the wait loop, released');
  asked = 0;
  assert.equal(await checksMain([], { cwd: REPO, host, git, hold, ...clock }), 4);
  assert.equal(opened.length, 1, 'no hold without --wait');
  t.mock.restoreAll();

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idle-hold-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const marker = path.join(dir, 'ran');
  const seen = [];
  const gateHold = () => {
    seen.push(`open ran=${fs.existsSync(marker)}`);
    return () => seen.push(`release ran=${fs.existsSync(marker)}`);
  };
  const command = `"${process.execPath}" -e "require('fs').writeFileSync('ran', '')"`;
  const result = runTests(dir, command, { home: dir, tree: null, slot: false, hold: gateHold });
  assert.equal(result.status, 0);
  assert.deepEqual(seen, ['open ran=false', 'release ran=true'], 'held from before the command to after it');
});

test('the route refuses without the secret', async (t) => {
  const base = await liveDeck(t);
  const body = JSON.stringify({ cwd: REPO });
  const before = crewSeenAt(REPO);
  const refused = await fetch(`${base}/api/crew-hold`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  assert.ok([401, 403].includes(refused.status), `refused with ${refused.status}`);
  await refused.body?.cancel();
  await sleep(20);
  assert.equal(crewSeenAt(REPO), before, 'no hold opened');

  const { bearer } = await import('../../hooks/lib/deck-secret.js');
  const headers = { 'content-type': 'application/json', ...bearer() };
  const bad = await fetch(`${base}/api/crew-hold`, { method: 'POST', headers, body: JSON.stringify({ cwd: '' }) });
  assert.equal(bad.status, 400, 'a bad cwd is a 400');
  await bad.body?.cancel();

  const controller = new AbortController();
  const held = await fetch(`${base}/api/crew-hold`, { method: 'POST', headers, body, signal: controller.signal });
  assert.equal(held.status, 200);
  assert.ok(heldNow(), 'with the secret the hold opens');
  controller.abort();
  assert.ok(await within(2_000, () => !heldNow()), 'and closes with its request');
});
