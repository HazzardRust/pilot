/**
 * A second press queues instead of refusing (gate2-frees-lane S6, spec 7): while one landing runs in
 * a repository, a Sign off on another gate2 there reads `queued`, and each settle starts the oldest
 * queued one, so two `land` children never run at once in one repository (gate2-lands A4). Every
 * spawn here is injected.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { exitRoute } from '../exit-route.mjs';
import { KIND_GATE2, SIGN_OFF } from '../items.mjs';
import { adoptLandings, closeLandedAtStart, landingsRunning, startLanding, startQueued } from '../landing.mjs';
import { DeckRefusal, addReply, dismissItem, interruptLandings, listItems, postItem, registerRun, setSlices } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';
import { renderThreadPage } from '../ui/render.mjs';
import { holdWrites, writeTurn } from '../write-line.mjs';

const reread = (id) => listItems().find((item) => item.id === id);
const deckLines = (id) => reread(id).replies.filter((message) => message.author === 'deck').map((message) => message.text);

/** A repository and a linked worktree of it, removed when the test ends. */
function aCheckout(t) {
  const made = (name) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pilot-queue-${name}-`));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
  };
  const repo = made('repo');
  fs.mkdirSync(path.join(repo, '.git'));
  const worktree = made('wt');
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${repo.replace(/\\/g, '/')}/.git/worktrees/feat-x\n`);
  return { repo, worktree };
}

/** A signed gate2 in `repo`; its run record is written by `recorded`, just before it starts, as a newer record replaces an older. */
function aGate2({ repo }) {
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ...withTicket({ pr: '#250', sha: '0305827' }, repo, 'yellow') });
  addReply(gate.id, SIGN_OFF);
  return gate;
}

/** The run record that names `worktree` for `gate`'s ticket. */
function recorded(gate, { worktree }) {
  const run = registerRun({ repo: gate.repo, pid: 4242 });
  setSlices(run.id, [], undefined, { slug: 'x', ticket: gate.ticket, worktree });
}

/** `spawn` as the tests drive it: every child kept, each exited by the test. */
function aSpawn() {
  const children = [];
  const spawn = () => {
    const child = new EventEmitter();
    child.pid = 9000 + children.length;
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.stderr = Object.assign(new EventEmitter(), { setEncoding() {} });
    children.push(child);
    return child;
  };
  const exit = (child, code, stdout = '') => {
    if (stdout) child.stdout.emit('data', stdout);
    child.emit('close', code, null);
  };
  return { spawn, children, exit };
}

test('a second press is queued', (t) => {
  tempDeck(t);
  const fake = aSpawn();
  const checkout = aCheckout(t);
  const first = aGate2(checkout);
  const second = aGate2(checkout);
  recorded(first, checkout);
  startLanding(first.id, { spawn: fake.spawn, env: {} });

  assert.doesNotThrow(() => addReply(second.id, SIGN_OFF), 'another gate2 landing in the repository refuses no press');
  startLanding(second.id, { spawn: fake.spawn, env: {} });

  assert.equal(fake.children.length, 1, 'nothing spawned');
  assert.equal(reread(second.id).landing.state, 'queued');
  assert.ok(reread(second.id).landing.pressedAt);
  assert.deepEqual(deckLines(second.id), [`landing queued behind ${first.id}`]);
});

test('the settle starts the queued one', async (t) => {
  tempDeck(t);
  const fake = aSpawn();
  const checkout = aCheckout(t);
  const first = aGate2(checkout);
  const second = aGate2(checkout);
  const third = aGate2(checkout);
  const deps = { spawn: fake.spawn, env: {} };
  recorded(first, checkout);
  for (const gate of [first, second, third]) startLanding(gate.id, deps);
  assert.equal(fake.children.length, 1);

  recorded(second, checkout);
  fake.exit(fake.children[0], 1);
  assert.equal(reread(first.id).landing.state, 'refused');
  await writeTurn();
  assert.equal(fake.children.length, 2, 'the settle started one, never two');
  assert.equal(reread(second.id).landing.state, 'running', 'the oldest queued');
  assert.equal(reread(third.id).landing.state, 'queued');
  assert.equal(deckLines(second.id).at(-1), `landing started in ${checkout.worktree}`);

  recorded(third, checkout);
  fake.exit(fake.children[1], 1);
  await writeTurn();
  assert.equal(reread(third.id).landing.state, 'running');
  assert.equal(fake.children.length, 3);
});

test('a press on its own running landing is still refused', (t) => {
  tempDeck(t);
  const fake = aSpawn();
  const checkout = aCheckout(t);
  const first = aGate2(checkout);
  const second = aGate2(checkout);
  recorded(first, checkout);
  startLanding(first.id, { spawn: fake.spawn, env: {} });
  startLanding(second.id, { spawn: fake.spawn, env: {} });

  assert.throws(() => addReply(first.id, SIGN_OFF), (error) => error instanceof DeckRefusal && new RegExp(`^gate2 ${first.id} is landing since \\d\\d:\\d\\d; nothing run$`).test(error.message));
  assert.throws(() => addReply(second.id, SIGN_OFF), (error) => error instanceof DeckRefusal && error.message === `gate2 ${second.id} is queued to land; nothing run`);
  const notYet = renderThreadPage(reread(second.id), listItems(), []).match(/<button[^>]*value="Not yet"[^>]*>/)?.[0];
  assert.match(notYet, /disabled/, 'the page offers no Not yet that a queued landing refuses');
  assert.equal(fake.children.length, 1);
});

test('a restart starts a queued landing', (t) => {
  tempDeck(t);
  const fake = aSpawn();
  const checkout = aCheckout(t);
  const first = aGate2(checkout);
  const second = aGate2(checkout);
  recorded(first, checkout);
  startLanding(first.id, { spawn: aSpawn().spawn, env: {} });
  startLanding(second.id, { spawn: aSpawn().spawn, env: {} });

  // The daemon's start-up sweep, in its order: the dead daemon's landing settles, then the queue is read.
  interruptLandings(() => false);
  closeLandedAtStart();
  recorded(second, checkout);
  startQueued({ spawn: fake.spawn, env: {} });
  startQueued({ spawn: fake.spawn, env: {} });

  assert.equal(fake.children.length, 1, 'started once');
  assert.equal(reread(second.id).landing.state, 'running');
});

test('a queued landing the user dismisses never starts', async (t) => {
  tempDeck(t);
  const fake = aSpawn();
  const checkout = aCheckout(t);
  const first = aGate2(checkout);
  const second = aGate2(checkout);
  recorded(first, checkout);
  startLanding(first.id, { spawn: fake.spawn, env: {} });
  startLanding(second.id, { spawn: fake.spawn, env: {} });

  dismissItem(second.id);
  assert.equal(reread(second.id).landing.state, 'refused');
  assert.equal(deckLines(second.id).at(-1), 'landing dismissed while queued; nothing run');
  recorded(second, checkout);
  fake.exit(fake.children[0], 1);
  await writeTurn();
  assert.equal(fake.children.length, 1, 'the settle starts nothing the user dismissed');
});

test('a landed gate2 frees the queue at once', async (t) => {
  tempDeck(t);
  const fake = aSpawn();
  const checkout = aCheckout(t);
  const first = aGate2(checkout);
  const second = aGate2(checkout);
  const deps = { spawn: fake.spawn, env: {} };
  recorded(first, checkout);
  startLanding(first.id, deps);
  startLanding(second.id, deps);
  assert.equal(reread(second.id).landing.state, 'queued');

  recorded(second, checkout);
  fake.exit(fake.children[0], 0, 'landed feat/x on pilot at 1a2b3c4\nmain gets pilot: #251\n');
  assert.equal(reread(first.id).landing.state, 'landed');
  await writeTurn();
  assert.equal(reread(second.id).landing.state, 'running', 'no ready press holds the repository');
  assert.equal(fake.children.length, 2);
});

/** One landing running and one queued behind it, with the write line held: after `settle`, the gap before the queued one starts lasts until `end`. */
function heldLine(t) {
  tempDeck(t);
  const fake = aSpawn();
  const checkout = aCheckout(t);
  const [first, second, third] = [aGate2(checkout), aGate2(checkout), aGate2(checkout)];
  const start = (gate) => (recorded(gate, checkout), startLanding(gate.id, { spawn: fake.spawn, env: {} }));
  const before = landingsRunning();
  start(first);
  start(second);
  let open;
  holdWrites(new Promise((resolve) => (open = resolve)));
  const settle = (child = 0) => (recorded(second, checkout), fake.exit(fake.children[child], 1));
  const end = () => (open(), writeTurn());
  /** The second's state, the third's, the `land` children spawned, and the landings counted. */
  const now = () => [reread(second.id).landing.state, reread(third.id).landing?.state, fake.children.length, landingsRunning() - before];
  return { second, third, start, settle, end, now };
}

// deck-never-blocks S17 (B2): the idle check reads the same count.
test('the gap before a queued landing starts counts as a landing, so an exit in it is refused', async (t) => {
  const { settle, end, now } = heldLine(t);
  const answer = {};
  const request = Object.assign(Readable.from(['{"version":"999.0.0"}']), { headers: { 'content-type': 'application/json' } });
  const asked = exitRoute(request, { writeHead: (status) => (answer.status = status), end: () => (answer.at = now()) }, { exit: () => assert.fail('the deck closed') });
  await once(request, 'end'); // in the line, ahead of the queued start
  settle();
  assert.deepEqual(now(), ['queued', undefined, 1, 1]);

  await end();
  await asked;
  assert.deepEqual(answer, { status: 409, at: ['queued', undefined, 1, 1] });
  assert.deepEqual(now(), ['running', undefined, 2, 1], 'then counted once');
});

test('a third Sign off in the gap may start first, and the queued one starts at the next settle', async (t) => {
  const { third, start, settle, end, now } = heldLine(t);
  settle();
  start(third);
  await end();
  assert.deepEqual(now(), ['queued', 'running', 2, 1], 'never two at once');

  settle(1);
  await writeTurn();
  assert.deepEqual(now(), ['running', 'refused', 3, 1]);
});

test('a queued landing dismissed in the gap never starts', async (t) => {
  const { second, settle, end, now } = heldLine(t);
  settle();
  dismissItem(second.id);
  await end();
  assert.deepEqual(now(), ['refused', undefined, 1, 0]);
});

test('a deck that closes in the gap leaves the queued landing for the next start', async (t) => {
  const { second, settle, end } = heldLine(t);
  settle();
  const closed = process.env.PILOT_DECK_DIR;
  tempDeck(t);
  fs.cpSync(closed, process.env.PILOT_DECK_DIR, { recursive: true }); // the store as the closed deck left it
  assert.equal(reread(second.id).landing.state, 'queued');

  const next = aSpawn();
  await adoptLandings({ spawn: next.spawn, env: {} });
  assert.deepEqual([reread(second.id).landing.state, next.children.length], ['running', 1]);
  await end();
});

// deck-never-blocks Q5: before, each pass of the loop tried it again, for ever.
test('a queued landing whose refusal cannot be stored is tried once, and starts at the next stored settle', async (t) => {
  const { settle, end, now } = heldLine(t);
  await end();
  t.mock.method(console, 'error', () => {});
  const { renameSync } = fs;
  let tries = 0;
  const full = t.mock.method(fs, 'renameSync', (from, to) => {
    if (path.basename(to) !== 'deck.json') return renameSync(from, to);
    tries += 1;
    throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
  });
  startQueued({ env: { PILOT_DECK_NO_LAND: '1' } }); // refused before it spawns
  for (let pass = 0; pass < 5; pass += 1) await writeTurn();
  full.mock.restore();
  assert.equal(tries, 1);
  assert.deepEqual(now(), ['queued', undefined, 1, 1], 'only the first landing is counted');

  settle();
  await writeTurn();
  assert.deepEqual(now(), ['running', undefined, 2, 1]);
});
