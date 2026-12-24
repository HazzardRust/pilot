/**
 * press-read-once S1 (spec 1, 1a, 4; L1-L3): each page a press makes a client refetch reads the store once, from
 * the shared deep-frozen snapshot, and a thread's notice clears by a write and a fresh snapshot, never by a delete
 * on the frozen deck. Every test runs a deck of its own on a free port over a temp store, never 4321.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { fillLanes } from '../chain.mjs';
import { closeCrewHandoffs, settleCrew } from '../crew-settle.mjs';
import { warmEncoder } from '../daemon.mjs';
import { KIND_CREW_HANDOFF, KIND_GATE1, KIND_GATE2, KIND_QUESTION, KIND_REPORT, KIND_STEPS, KIND_TICKET } from '../items.mjs';
import { ensureLanderSoon, reconcileLanders } from '../lander.mjs';
import { adoptLandings, closeLandedAtStart, startLanding } from '../landing.mjs';
import { createDeckHttpServer } from '../server.mjs';
import { callTool, runTool } from '../server-tools.mjs';
import { waitForReplies } from '../server-wait.mjs';
import { addReply, archiveOld, beginLanding, listItems, needTicket, postItem, recordsFor, registerRun, repliesSince, setSlices, storeDir, takeTicket } from '../store.mjs';
import { readDeck, writeDeck } from '../store-core.mjs';
import { takeTickets } from '../store-tickets.mjs';
import { readLander, writeLander } from '../store-landers.mjs';
import { deckSnapshot, snapshotParses } from '../store-snapshot.mjs';
import { seeThread } from '../view/thread.mjs';
import { deckOnAPort, postStored, shapedTicketBody, takeLive, tempDeck, withTicket } from '../testUtils.mjs';
import { writeTurn } from '../write-line.mjs';

const REPO = path.join('D:', 'work', 'press');
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

/** The `deck.json` opens a call makes, as the bench's preload counts them: a read open of the store file. */
async function opensOf(call) {
  const open = fs.openSync;
  let opens = 0;
  const spy = mock.method(fs, 'openSync', function (file, flags, ...rest) {
    if (String(file).endsWith('deck.json') && (flags === undefined || flags === 'r')) opens += 1;
    return open.call(this, file, flags, ...rest);
  });
  try {
    await call();
  } finally {
    spy.mock.restore();
  }
  return opens;
}

async function page(url) {
  const response = await fetch(url);
  return { status: response.status, html: await response.text() };
}

const ask = (title) => postItem({ kind: KIND_QUESTION, title, body: 'A or B', repo: REPO, author: '' });
const noticed = (title) =>
  postStored({ kind: KIND_QUESTION, title, body: 'A or B', repo: REPO, resolution: 'Took A.', resolvedAt: ago(1000), notice: true });

test('each page read opens the store once after a write and not at all on a repeat', async (t) => {
  const base = await deckOnAPort(t);
  const thread = ask('Counted');

  const opened = {};
  for (const route of ['/', '/items', `/thread/${thread.id}`]) {
    addReply(thread.id, `a write before ${route}`);
    const first = await opensOf(async () => assert.equal((await page(`${base}${route}`)).status, 200));
    const repeat = await opensOf(async () => assert.equal((await page(`${base}${route}`)).status, 200));
    opened[route.split('/')[1] || 'home'] = [first, repeat];
  }

  // [after a write, on a repeat] per page: at most the one shared parse, then none.
  for (const [route, [first, repeat]] of Object.entries(opened)) {
    assert.ok(first <= 1 && repeat === 0, `deck.json opens ${JSON.stringify(opened)}; ${route} broke the bar`);
  }
});

test('a write then a read shows it', async (t) => {
  const base = await deckOnAPort(t);
  const thread = ask('Shown');
  await page(`${base}/`);

  addReply(thread.id, 'the pressed reply');
  const later = ask('Posted after the first read');

  assert.match((await page(`${base}/`)).html, /Posted after the first read/);
  assert.match((await page(`${base}/thread/${thread.id}`)).html, /the pressed reply/);
  assert.ok(later.id);
});

test('a notice clears without touching the snapshot', async (t) => {
  const base = await deckOnAPort(t);
  const item = noticed('Seen at last');
  assert.ok((await page(`${base}/`)).html.includes(`data-notice="${item.id}"`), 'the notice is drawn before the thread is seen');
  deckSnapshot();
  const parses = snapshotParses();

  const { status, html } = await page(`${base}/thread/${item.id}`);

  assert.equal(status, 200);
  assert.ok(snapshotParses() - parses <= 1, `${snapshotParses() - parses} snapshot parses after the clear`);
  assert.equal(listItems().find((each) => each.id === item.id).notice, undefined, 'the store holds no notice');
  assert.equal(deckSnapshot().items.find((each) => each.id === item.id).notice, undefined, 'the snapshot holds none');
  assert.ok(!html.includes(`data-notice="${item.id}"`), 'the thread page draws none');
  assert.ok(!(await page(`${base}/`)).html.includes(`data-notice="${item.id}"`), 'nor does the home page');
});

test('every page renders over the frozen deck', async (t) => {
  const base = await deckOnAPort(t);
  const thread = ask('Plain');
  const old = postStored({ kind: KIND_QUESTION, title: 'Archived', body: 'x', repo: REPO, postedAt: ago(41 * DAY), resolvedAt: ago(40 * DAY) });
  archiveOld();
  assert.ok(Object.isFrozen(deckSnapshot().items), 'the pages read a deep-frozen deck');

  for (const url of [`${base}/`, `${base}/?all=1`, `${base}/?run=${encodeURIComponent(REPO)}`, `${base}/items`, `${base}/thread/${thread.id}`, `${base}/thread/${old.id}`]) {
    assert.equal((await page(url)).status, 200, url);
  }
});

test('seeThread and settleCrew run over the frozen deck', (t) => {
  tempDeck(t);
  const item = noticed('Seen in the Rune view');
  const ticket = postStored({ kind: KIND_TICKET, title: 'yellow', body: shapedTicketBody('yellow'), repo: REPO, sliceCount: 3, state: 'yellow' });
  const handoff = postItem({ kind: KIND_CREW_HANDOFF, title: `Handoff: pilot-co-pilot on ${ticket.id} paused itself`, body: `Ticket: ${ticket.id}.`, repo: REPO, ticket: ticket.id });
  postItem({ kind: KIND_QUESTION, title: 'Which?', body: 'A or B.', repo: REPO, options: ['A', 'B'], ticket: ticket.id });
  needTicket(ticket.id);
  let announced = 0;
  const announce = () => {
    announced += 1;
  };

  seeThread(item.id, announce);
  assert.equal(settleCrew(announce), 1);

  assert.equal(announced, 2, 'one announcement for the clear, one for the close');
  assert.equal(deckSnapshot().items.find((each) => each.id === item.id).notice, undefined);
  assert.ok(deckSnapshot().items.find((each) => each.id === handoff.id).resolvedAt, 'the crew-handoff closed');
  assert.equal(closeCrewHandoffs(ticket.id), '', 'nothing left open to close');
});

// S3 (behaviour 1): the start runs the store encoder once so the first press's write is not its cold first call.
test('the encoder warm-up writes nothing, reads the store once at most, and a failure is only logged', async (t) => {
  tempDeck(t);
  addReply(ask('Warmed').id, 'a reply, so the machine file is written too');
  const files = ['deck.json', 'machine.json'].map((name) => path.join(storeDir(), name));
  const state = () => files.map((file) => [fs.readFileSync(file, 'utf8'), fs.statSync(file).mtimeMs]);
  const before = state();

  const opens = await opensOf(() => warmEncoder());

  assert.ok(opens <= 1, `${opens} deck.json opens`);
  assert.deepEqual(state(), before, 'deck.json and machine.json are byte-identical and untouched');
  const logged = [];
  assert.doesNotThrow(() => warmEncoder({ read: () => { throw new Error('store unreadable'); }, log: (line) => logged.push(line) }));
  assert.match(logged.join('\n'), /store unreadable/);
});

// S3 (behaviour 2): the press's response is sent before the parse its change notice costs the waiters.
test('a press answers before the post-write snapshot parse, and a parked waiter still hears it', async (t) => {
  tempDeck(t);
  const thread = ask('Answered first');
  const server = createDeckHttpServer({ secret: null });
  const parsesAtEnd = [];
  server.prependListener('request', (request, response) => {
    const end = response.end;
    response.end = function (...args) {
      parsesAtEnd.push(snapshotParses());
      return end.apply(this, args);
    };
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))));
  const base = `http://127.0.0.1:${server.address().port}`;
  const hangup = new AbortController();
  t.after(() => hangup.abort());
  const heard = waitForReplies({ since: repliesSince(0, 0).seq, timeoutMs: 10_000, signal: hangup.signal, heard: () => true, take: () => {} });
  deckSnapshot();
  const before = snapshotParses();

  const pressed = await fetch(`${base}/reply`, { method: 'POST', body: new URLSearchParams({ id: thread.id, text: 'pressed' }), redirect: 'manual' });

  assert.equal(pressed.status, 303);
  assert.deepEqual(parsesAtEnd, [before], 'no snapshot parse ran before the press was answered');
  assert.deepEqual((await heard).replies.map((reply) => reply.text), ['pressed'], 'the parked waiter heard the reply');
  assert.match((await page(`${base}/thread/${thread.id}`)).html, /pressed/);

  // A tool's post too (deck-never-blocks S8): its answer goes out before the parse its notice costs.
  await setImmediate();
  deckSnapshot();
  const settled = snapshotParses();
  const posted = await fetch(`${base}/api/tool`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'deck_post', arguments: { kind: KIND_QUESTION, title: 'Posted', body: 'A or B', repo: REPO } }) });

  assert.equal(posted.status, 200);
  assert.equal(parsesAtEnd.at(-1), settled, 'no snapshot parse ran before the post was answered');
});

/** How often `call` opens `deck.json` to read it and renames a new one into place, and what it answered. */
async function storeUse(call) {
  const rename = fs.renameSync;
  let writes = 0;
  let answer;
  const spy = mock.method(fs, 'renameSync', function (from, to) {
    if (path.basename(String(to)) === 'deck.json') writes += 1;
    return rename.call(this, from, to);
  });
  try {
    const reads = await opensOf(async () => {
      answer = await call();
    });
    return { reads, writes, answer: answer.content[0].text };
  } finally {
    spy.mock.restore();
  }
}

/** A closed yellow ticket and its closed gate2, landed: what a store keeps of each feature that landed. */
function landedGate(repo) {
  const closed = { resolution: 'landed', resolvedAt: ago(1000) };
  const ticket = postStored({ kind: KIND_TICKET, title: 'Landed', body: shapedTicketBody('yellow'), repo, state: 'yellow', ...closed });
  postStored({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ticket: ticket.id, landing: { state: 'landed', at: ago(1000), sha: '1a2b3c4' }, ...closed });
}

// deck-never-blocks S13 (B2): the start's sweeps share the one parse, however many features landed and in how many repositories.
test("the start's sweeps read the store once between them and write nothing when nothing is left to settle", async (t) => {
  tempDeck(t);
  for (const name of ['one', 'one', 'two']) landedGate(path.join('D:', 'work', name));

  const { reads, writes } = await storeUse(async () => {
    await adoptLandings({ table: () => [] });
    await reconcileLanders({ read: async () => [] });
    closeLandedAtStart();
    return { content: [{}] };
  });

  assert.deepEqual([reads, writes], [1, 0], '[reads, writes]');
});

// deck-never-blocks S13 (B2): the two steps a Sign off takes after its stored answer, a lane fill and a landing's start.
test('a Sign off fills both lanes in one write, and stores its landing and the row note in one more', async (t) => {
  tempDeck(t);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'press-once-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const { id: signed } = postStored({ kind: KIND_TICKET, title: 'Signed', body: shapedTicketBody('yellow'), repo, state: 'yellow' });
  const run = registerRun({ repo, pid: 4242 });
  setSlices(run.id, [{ slice: 'x', state: 'in QA' }], undefined, { slug: 'x', ticket: signed, worktree: path.join(repo, 'gone') });
  const gate = postStored({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ticket: signed, sha: '1a2b3c4' });
  const waiting = ['green', 'red'].map((state) => postStored({ kind: KIND_TICKET, title: state, body: shapedTicketBody(state), repo, state }).id);
  const stored = (id) => listItems().find((item) => item.id === id);

  const fill = await storeUse(() => ({ content: [{ text: fillLanes(repo, gate.id) }] }));

  assert.deepEqual([...fill.answer].sort(), [...waiting].sort());
  assert.ok(waiting.every((id) => stored(id).live === true), 'both lanes are filled');
  assert.deepEqual(stored(gate.id).replies.map(({ text }) => text), [`lane freed: ${fill.answer.join(', ')} taken live at the press`]);

  const recreate = () => new Promise(() => {}); // still out: what is stored was stored before the wait (L12)
  const start = await storeUse(() => ({ content: [{ text: startLanding(gate.id, { env: {}, recreate }) }] }));

  assert.equal(stored(gate.id).landing.state, 'running');
  assert.match(recordsFor(repo).find((record) => record.ticket === signed).slices[0].state, /^landing started in /);
  const second = postStored({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ticket: waiting[0], sha: '1a2b3c4' });
  const queue = await storeUse(() => ({ content: [{ text: startLanding(second.id, { env: {}, recreate }) }] }));
  assert.equal(stored(second.id).landing.state, 'queued');

  const counts = Object.fromEntries(Object.entries({ fill, start, queue }).map(([step, { reads, writes }]) => [step, [reads, writes]]));
  assert.deepEqual(counts, { fill: [1, 1], start: [1, 1], queue: [1, 1] }, 'each step [reads, writes]');
});

test('a refused take changes nothing and stops no other', (t) => {
  tempDeck(t);
  const closed = postStored({ kind: KIND_TICKET, title: 'Closed', body: shapedTicketBody(), repo: REPO, state: 'green', resolution: 'done', resolvedAt: ago(1000) });
  const open = postStored({ kind: KIND_TICKET, title: 'Open', body: shapedTicketBody(), repo: REPO, state: 'red' });

  const { taken, refused } = takeTickets(readDeck(), [closed.id, open.id]);

  assert.deepEqual(taken, [open.id]);
  assert.throws(() => takeTicket(closed.id), { message: refused[0].message }, "the refusal is takeTicket's own");
  assert.equal(refused.length, 1);
  const live = listItems().filter((item) => item.live).map(({ id }) => id);
  assert.deepEqual(live, [open.id]);
  const before = fs.readFileSync(path.join(storeDir(), 'deck.json'), 'utf8');
  assert.deepEqual(takeTickets(readDeck(), [closed.id]).taken, []);
  assert.equal(fs.readFileSync(path.join(storeDir(), 'deck.json'), 'utf8'), before, 'nothing taken writes nothing');
});

test('a landing whose row note fails stores neither', (t) => {
  tempDeck(t);
  const gate = postStored({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo: REPO });
  const file = path.join(storeDir(), 'deck.json');
  const before = fs.readFileSync(file, 'utf8');

  assert.throws(() => beginLanding(gate.id, { worktree: 'w', within: () => { throw new Error('no note'); } }), /no note/);

  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

/** `n` signed features of one repository, each gate2 with its run record and a worktree that is there, and a `land` child the test ends. */
function landable(t, n) {
  const made = (name) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `settle-${name}-`));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
  };
  const repo = made('repo');
  fs.mkdirSync(path.join(repo, '.git'));
  const gates = Array.from({ length: n }, (_, i) => {
    const slug = `x${i}`;
    const worktree = made('wt');
    fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${repo.replaceAll('\\', '/')}/.git/worktrees/${slug}\n`);
    const { id: ticket } = postStored({ kind: KIND_TICKET, title: slug, body: shapedTicketBody('yellow'), repo, state: 'yellow' });
    setSlices(registerRun({ repo, pid: 4242 }).id, [{ slice: slug, state: 'in QA' }], undefined, { slug, ticket, worktree });
    const gate = postStored({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ticket, sha: '1a2b3c4', options: ['Sign off'] });
    addReply(gate.id, 'Sign off');
    return { id: gate.id, ticket };
  });
  const children = [];
  const spawn = () => {
    const child = Object.assign(new EventEmitter(), { pid: 9000 + children.length });
    for (const name of ['stdout', 'stderr']) child[name] = Object.assign(new EventEmitter(), { setEncoding() {} });
    children.push(child);
    return child;
  };
  const row = (ticket) => recordsFor(repo).find((record) => record.ticket === ticket).slices[0].state;
  return { repo, gates, children, row, deps: { spawn, env: {} } };
}

/** What `child`'s exit makes the store do: `[reads of its own, writes, parses the pages share]`. */
async function settleUse(child, code, said, after = () => {}) {
  const parses = snapshotParses();
  const { reads, writes } = await storeUse(async () => {
    child.stdout.emit('data', said);
    child.emit('close', code, null);
    await after();
    return { content: [{}] };
  });
  const shared = snapshotParses() - parses;
  return [reads - shared, writes, shared];
}

// deck-never-blocks S14 (B2): the first landing's settle held the deck for most of a second beside the second Sign off.
test('a landing settles its thread, its row and its gate2 in one read and one write', async (t) => {
  tempDeck(t);
  const { gates: [refused, landed], children, row, deps } = landable(t, 2);
  const stored = (id) => listItems().find((item) => item.id === id);

  startLanding(refused.id, deps);
  const no = await settleUse(children[0], 1, 'NOT landed: the suite is red');
  assert.equal(stored(refused.id).landing.state, 'refused');
  assert.equal(row(refused.ticket), 'refused: the suite is red');

  const asked = postStored({ kind: KIND_QUESTION, title: 'Which way?', body: 'A or B', repo: stored(landed.id).repo, ticket: landed.ticket, blocking: true, author: 'lander' });
  startLanding(landed.id, deps);
  const yes = await settleUse(children[1], 0, 'landed feat/x1 on pilot at 1a2b3c4');
  assert.equal(stored(landed.id).landing.state, 'landed');
  assert.equal(stored(landed.id).resolution, 'landed at 1a2b3c4');
  assert.equal(stored(asked.id).resolution, 'Moot: landed 1a2b3c4');
  assert.match(row(landed.ticket), /^landed: /);

  assert.deepEqual({ no, yes }, { no: [1, 1, 1], yes: [1, 1, 1] }, '[own reads, writes, shared parses]');
});

test('a settle starts the queued landing in a later pass, on one read of its own', async (t) => {
  tempDeck(t);
  const { gates: [first, second, third], children, row, deps } = landable(t, 3);
  const states = () => [first, second, third].map(({ id }) => listItems().find((item) => item.id === id).landing.state);
  for (const { id } of [first, second, third]) startLanding(id, deps);
  assert.deepEqual(states(), ['running', 'queued', 'queued']);

  const use = await settleUse(children[0], 1, 'NOT landed: the suite is red', async () => {
    assert.equal(children.length, 1, 'not in the settle itself');
    await writeTurn();
  });

  assert.deepEqual(states(), ['refused', 'running', 'queued']);
  assert.equal(children.length, 2, 'one land in the repository at a time');
  assert.equal(listItems().find((item) => item.id === second.id).landing.pid, children[1].pid);
  assert.deepEqual([row(first.ticket), row(second.ticket).slice(0, 18)], ['refused: the suite is red', 'landing started in']);
  // Writes: the settle, `running` before the spawn, the pid after it. Reads: the settle's, the start's, the third's place in the queue.
  assert.deepEqual([use[0], use[1]], [3, 3], '[own reads, writes]');
});

// deck-never-blocks S14 (B3): a note is a cell on a table, and the landing is signed.
test('a row note that throws is logged, and the landing is still stored and started, and settles', async (t) => {
  tempDeck(t);
  const { gates: [{ id, ticket }], children, deps } = landable(t, 1);
  const deck = readDeck();
  deck.records.find((entry) => entry.record.ticket === ticket).record.slices = [null]; // the row merge throws on it
  writeDeck(deck);
  const logged = t.mock.method(console, 'error', () => {});
  const landing = () => listItems().find((item) => item.id === id).landing;

  const { reads, writes } = await storeUse(() => ({ content: [{ text: startLanding(id, deps) }] }));

  assert.equal(landing()?.state, 'running');
  assert.deepEqual([reads, writes], [1, 2], '[reads, writes]: running with its line, then the pid');
  assert.equal(children.length, 1, 'land is spawned');
  assert.match(String(logged.mock.calls[0].arguments), /a landing step failed/);

  children[0].stdout.emit('data', 'landed feat/x0 on pilot at 1a2b3c4');
  children[0].emit('close', 0, null);
  assert.equal(landing().state, 'landed');
});

// deck-never-blocks S13 (B3, L12): the order a press stores and answers in; the lander's start comes after both.
test('running, then queued, are stored before each Sign off is answered', async (t) => {
  tempDeck(t);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'press-order-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const gates = ['a', 'b'].map((slug) => {
    const { id: ticket } = postStored({ kind: KIND_TICKET, title: slug, body: shapedTicketBody('yellow'), repo, state: 'yellow' });
    setSlices(registerRun({ repo, pid: 4242 }).id, [{ slice: slug, state: 'in QA' }], undefined, { slug, ticket, worktree: path.join(repo, 'gone', slug) });
    return postStored({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ticket, sha: '1a2b3c4', options: ['Sign off'] }).id;
  });
  const recreate = () => new Promise(() => {});
  const server = createDeckHttpServer({ secret: null, land: (id, deps) => startLanding(id, { ...deps, env: {}, recreate }) });
  const atEnd = [];
  server.prependListener('request', (request, response) => {
    const end = response.end;
    response.end = function (...args) {
      atEnd.push(gates.map((id) => listItems().find((item) => item.id === id).landing?.state));
      return end.apply(this, args);
    };
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))));
  const origin = `http://127.0.0.1:${server.address().port}`;

  for (const id of gates) {
    const { status } = await fetch(`${origin}/reply`, { method: 'POST', headers: { origin }, body: new URLSearchParams({ id, choice: 'Sign off' }), redirect: 'manual' });
    assert.equal(status, 303);
  }

  assert.deepEqual(atEnd, [['running', undefined], ['running', 'queued']]);
});

test("a Sign off's lander starts on a later turn, and one that throws is only logged", async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const started = [];
  const announced = [];
  const announce = (why) => announced.push(why);
  ensureLanderSoon(REPO, announce, (repo) => {
    started.push(repo);
    throw new Error('no lander');
  });
  await setImmediate();
  assert.deepEqual(started, [], 'not in the press, nor in the turn its notice runs in');
  await setImmediate();
  await setImmediate();
  assert.deepEqual(started, [REPO]);
  ensureLanderSoon(REPO, announce, () => ({ started: false }));
  ensureLanderSoon(REPO, announce, () => ({ started: true }));
  for (let pass = 0; pass < 4; pass += 1) await setImmediate();
  assert.deepEqual(announced, ['lander'], 'a start alone is announced: it closed hand-offs after the press was');
  assert.match(String(logged.mock.calls[0].arguments), /no lander started in .*no lander/);
});

// deck-never-blocks S13 (B2): a request is answered between two parts of the warm-up.
test('the encoder warm-up yields between its parts', async (t) => {
  tempDeck(t);
  const items = Array.from({ length: 120 }, (_, n) => ({ id: `itm_${n}`, kind: KIND_QUESTION, repo: REPO, replies: [] }));
  let turns = 0;
  let warming = true;
  const count = () => warming && (turns += 1, globalThis.setImmediate(count));
  globalThis.setImmediate(count);

  await warmEncoder({ read: () => ({ items }) });
  warming = false;

  assert.ok(turns >= 3, `${turns} turns of the event loop while 120 items were encoded`);
});

// deck-never-blocks S8 (B1, B2). A plain directory, so no check runs git.
test('a gate1 and a gate2 post each read and write the store once', async (t) => {
  tempDeck(t);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-once-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const run = registerRun({ repo, pid: 4242 });
  const design = withTicket({ artefact: 'docs/design/x/architecture.md', sha: '18a7d20', locked: 1, slices: '| S1 |' }, repo);
  deckSnapshot();

  const gate1 = await storeUse(() => runTool('deck_post', { kind: KIND_GATE1, title: 'Gate 1', body: 'The design.\nBase: pilot', repo, run: run.id, ...design }));

  assert.equal(listItems().filter((item) => item.kind === KIND_GATE1).length, 1);

  const { id: ticket } = postStored({ kind: KIND_TICKET, title: 'Pear', body: shapedTicketBody(), repo, state: 'yellow' });
  takeLive(ticket);
  callTool('deck_status', { run: run.id, slug: 'pear', ticket, slices: [] });
  const checks = '| spec line | result | evidence |\n| --- | --- | --- |\n| 3 | pass | a test |';
  deckSnapshot();

  const gate2 = await storeUse(() => runTool('deck_post', { kind: KIND_GATE2, title: 'Gate 2', body: checks, repo, run: run.id, pr: '#4', sha: '18a7d20', ticket, author: 'pilot:pilot-qa', comment: checks }));

  const counts = { gate1: [gate1.reads, gate1.writes], gate2: [gate2.reads, gate2.writes] };
  assert.deepEqual(counts, { gate1: [1, 1], gate2: [1, 1] }, 'each gate [reads, writes]');
  assert.match(gate2.answer, new RegExp(`${ticket} is now green \\(concluding\\); the yellow lane is free`));
  assert.equal(recordsFor(repo).find((record) => record.ticket === ticket).qaComment, checks, "QA's comment is on the record");
  assert.equal(listItems().find((item) => item.id === ticket).state, 'green');
});

/** A landed gate2 on a green ticket with its run record, in a directory that is not there, so git lists nothing. */
function reportable(closed) {
  const repo = path.join('D:', 'work', 'report-once');
  const ticket = postStored({ kind: KIND_TICKET, title: 'Pear', body: shapedTicketBody(), repo, state: 'green' }).id;
  setSlices(registerRun({ repo, pid: 4242 }).id, [{ slice: 'S1', state: 'merged', pr: 12 }], undefined, { slug: 'pear', ticket });
  const gate = postStored({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ticket, landing: { state: 'landed', at: ago(1000), sha: '1a2b3c4', line: 'landed feat/pear on pilot at 1a2b3c4' }, ...closed });
  const on = (kind) => listItems().filter((item) => item.kind === kind && item.ticket === ticket);
  const post = () => runTool('deck_post', { kind: KIND_REPORT, ticket, repo, author: 'pilot:pilot-lander' });
  return { repo, ticket, gate, on, post };
}

// deck-never-blocks S16 (B2, B3).
test("a closing report posts its steps, itself, its line, its finish and its lander's move in one read and one write", async (t) => {
  tempDeck(t);
  const { repo, ticket, on, post } = reportable({ resolution: 'landed at 1a2b3c4', resolvedAt: ago(1000) });
  const moved = ago(60_000);
  writeLander(repo, { pid: 4243, startedAt: moved, lastMoveAt: moved, moveless: 0 });
  deckSnapshot();

  const { reads, writes } = await storeUse(post);

  assert.deepEqual([reads, writes], [1, 1], '[reads, writes]');
  assert.deepEqual(listItems().slice(-2).map(({ kind }) => kind), [KIND_STEPS, KIND_REPORT], 'the steps before the report');
  assert.equal(listItems().find((item) => item.id === ticket).state, 'green', 'left green under its open steps thread');
  assert.equal(on(KIND_REPORT)[0].replies.length, 1, 'its report due line');
  assert.equal(recordsFor(repo).find((record) => record.ticket === ticket).finished, 'closing report posted');
  assert.ok(readLander(repo).lastMoveAt > moved, "the lander's idle clock starts again");
});

test('a closing report refused at the write stores nothing, and a retry posts it whole', async (t) => {
  tempDeck(t);
  const { gate, on, post } = reportable({});
  const file = path.join(storeDir(), 'deck.json');
  const before = fs.readFileSync(file, 'utf8');

  await assert.rejects(post(), new RegExp(`once its gate2 is resolved, and ${gate.id} is open`));

  assert.equal(fs.readFileSync(file, 'utf8'), before);
  const deck = readDeck();
  Object.assign(deck.items.find((item) => item.id === gate.id), { resolution: 'landed at 1a2b3c4', resolvedAt: ago(0) });
  writeDeck(deck);
  await post();
  assert.deepEqual([on(KIND_STEPS).length, on(KIND_REPORT).length], [1, 1]);
});

test("a closing report whose lander's move cannot be stamped is stored whole, and the throw is logged", async (t) => {
  tempDeck(t);
  const { repo, ticket, on, post } = reportable({ resolution: 'landed at 1a2b3c4', resolvedAt: ago(1000) });
  const moved = ago(60_000);
  writeLander(repo, { pid: 4243, startedAt: moved, lastMoveAt: moved, moveless: 0 });
  const logged = t.mock.method(console, 'error', () => {});
  const clock = t.mock.method(Date, 'now', () => 9e15); // past the last date there is, so the stamp's toISOString throws

  await post();
  clock.mock.restore();

  assert.ok(logged.mock.calls.some(({ arguments: [said] }) => said === '[deck] a lander move was not stamped:'));
  assert.deepEqual([on(KIND_STEPS).length, on(KIND_REPORT).length], [1, 1]);
  assert.equal(recordsFor(repo).find((record) => record.ticket === ticket).finished, 'closing report posted');
  assert.equal(readLander(repo).lastMoveAt, moved);
});
