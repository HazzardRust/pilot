/**
 * `pilot stop` (stop-command S1, spec 1-3, 7, 8, 10, 11): what it ends, in which order, its lines and its exit code,
 * over a temp store, a given process list and a `kill` that ends nothing real.
 */
import './no-open.mjs';

import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { KIND_TICKET, repoKey } from '../items.mjs';
import { agentFact } from '../run-times.mjs';
import { postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const { main, stop } = await import('../stop.mjs');
const { readDeck, writeDeck } = await import('../store-core.mjs');
const { newRun } = await import('../runs.mjs');
const { setCoPilot } = await import('../store-runs.mjs');
const { writeLander } = await import('../store-landers.mjs');
const { noteRight, openRight } = await import('../rights.mjs');
const { storeDir } = await import('../store-dir.mjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPO = path.resolve('/work/harbour');
const DECK = 900;
const AGENT = 'pilot:pilot-implementer';

/** Ages in seconds, all under two minutes: a run dated before the machine booted is judged dead. */
const row = (pid, ppid, name, command, ageS) => ({ pid, ppid, name, command, ageS });
const node = (pid, ppid, script, ageS) => row(pid, ppid, 'node.exe', `node ${path.join(ROOT, script)}`, ageS);

/**
 * A computer with a clock of its own. `table` is its process list; ending a pid takes its row away, and the clients of an
 * ended window go with it unless `stays` names them. `ago(s)` is a stamp that many seconds before now.
 */
function computer(t, { stays = [], deckUp = true } = {}) {
  tempDeck(t);
  let clock = Date.now();
  const world = { table: deckUp ? [node(DECK, 1, 'deck/daemon.mjs', 110)] : [], killed: [], reads: 0 };
  const gone = (pid) => { world.table = world.table.filter((p) => p.pid !== pid); };
  world.ago = (s) => new Date(clock - s * 1000).toISOString();
  world.deps = {
    read: () => { world.reads += 1; return world.table; },
    alive: (pid) => world.table.some((p) => p.pid === pid),
    kill: (pid) => {
      world.killed.push(pid);
      if (stays.includes(pid)) return;
      for (const child of world.table.filter((p) => p.ppid === pid && !stays.includes(p.pid))) gone(child.pid);
      gone(pid);
    },
    now: () => clock,
    pause: async (ms) => { clock += ms; },
    deckPid: async () => (world.table.some((p) => p.pid === DECK) ? DECK : null),
    self: 1,
    env: {},
  };
  /** A session: its window `claude` at `pid`, its client at `pid + 1`, registered `registered` seconds ago. */
  world.session = (pid, { repo = REPO, feature, registered = 97, window = row(pid, 2, 'claude.exe', 'claude', 100), client = node(pid + 1, pid, 'deck/client.mjs', 98) } = {}) => {
    world.table.push(...[window, client].filter(Boolean));
    // Stored as `registerRun` stores it, which itself would drop the first session as the second registers: no such process is up.
    const run = { ...newRun({ repo, pid: pid + 1, session: `s${pid}`, now: new Date(world.ago(registered)) }), ...(feature && { feature }) };
    change((deck) => { deck.runs = [...(deck.runs ?? []), run]; });
  };
  return world;
}

function change(edit) {
  const deck = readDeck();
  edit(deck);
  writeDeck(deck);
}

const ticket = (repo = REPO) => postStored({ kind: KIND_TICKET, title: 'Building', body: shapedTicketBody('building'), repo, sliceCount: 60, state: 'yellow' });
const landing = (state, repo = REPO) => {
  const { id } = ticket(repo);
  change((deck) => { deck.items.find((item) => item.id === id).landing = { state }; });
};
const agent = (start, end) => change((deck) => {
  let record = agentFact({ slug: 'boats', slices: [] }, { id: 'a1', agent: AGENT, start });
  if (end) record = agentFact(record, { id: 'a1', agent: AGENT, end });
  deck.records = [{ repo: repoKey(REPO), record }];
});

test('an idle session is closed by its window alone, then the deck', async (t) => {
  const pc = computer(t);
  pc.session(100, { feature: 'Boats' });
  assert.deepEqual(await stop({}, pc.deps), { lines: ['closed harbour (Boats)', 'stopped the deck'], code: 0 });
  assert.deepEqual(pc.killed, [100, DECK], 'the window and the deck, each by its own pid, the deck last');
  assert.deepEqual(await stop({}, pc.deps), { lines: ['Nothing to stop. Run `pilot update` now.'], code: 0 }, 'a second run');
});

test('only a proven process is ended', async (t) => {
  const cases = {
    'a client pid now an older program': [{ client: row(101, 100, 'node.exe', 'node server.js', 98) }, /process 101 could not be shown/],
    'a client of no known start': [{ client: node(101, 100, 'deck/client.mjs', 0), registered: 1 }, /process 101 could not be shown/],
    'a window that is not claude': [{ window: row(100, 2, 'Code.exe', 'Code', 100) }, /its window is not one pilot recognises/],
    'a window of no known start': [{ window: row(100, 2, 'claude.exe', 'claude', 0) }, /its window is not one pilot recognises/],
  };
  for (const [name, [given, why]] of Object.entries(cases)) {
    await t.test(name, async (t) => {
      const pc = computer(t);
      pc.session(100, given);
      const { lines, code } = await stop({ force: true }, pc.deps);
      assert.deepEqual(pc.killed, []);
      assert.match(lines[0], why);
      assert.equal(lines[1], 'left the deck: a session is still open');
      assert.equal(code, 1);
    });
  }

  await t.test('a client pid handed on after the session died is no session', async (t) => {
    const pc = computer(t, { deckUp: false });
    pc.session(100, { client: node(101, 100, 'deck/client.mjs', 5) });
    assert.equal((await stop({}, pc.deps)).code, 0);
    assert.deepEqual(pc.killed, []);
  });

  await t.test('a list that cannot be read', async (t) => {
    const pc = computer(t);
    pc.session(100);
    const { lines, code } = await stop({ force: true }, { ...pc.deps, read: () => { throw new Error('no CIM'); } });
    assert.deepEqual([pc.killed, code], [[], 1]);
    assert.match(lines.join('\n'), /^could not read the process list, so nothing was stopped/);
  });

  for (const [name, window, client] of [['gone', null], ['a later claude with its number', row(100, 2, 'claude.exe', 'claude', 50)], ['gone and init took the client in', row(1, 0, 'systemd', '/sbin/init', 110), node(101, 1, 'deck/client.mjs', 98)]]) {
    await t.test(`the client alone when its window is ${name}`, async (t) => {
      const pc = computer(t, { deckUp: false });
      pc.session(100, { window, client });
      // The command's own parents end at init too, which makes no client init took in its own.
      if (window?.pid !== 1) pc.table.push(row(1, 0, 'systemd', '/sbin/init', 110));
      pc.table.push(row(300, 1, 'node', 'node bin/pilot.mjs stop', 1));
      pc.deps.self = 300;
      assert.deepEqual(await stop({}, pc.deps), { lines: ['closed harbour'], code: 0 });
      assert.deepEqual(pc.killed, [101]);
    });
  }
});

test('work in progress is left', async (t) => {
  const works = {
    'a landing running': [() => landing('running'), 'a landing is running'],
    'a landing queued': [() => landing('queued'), 'a landing is queued'],
    'an agent with no end': [(pc) => agent(pc.ago(60)), 'an agent is still working (implementer)'],
    'an agent from before the session registered again': [(pc) => agent(pc.ago(60)), 'an agent is still working (implementer)', { registered: 10 }],
    'an agent started in the same second as the window': [(pc) => agent(pc.ago(101)), 'an agent is still working (implementer)'],
    'an agent and a window of no known start': [(pc) => agent(pc.ago(5000)), 'an agent is still working (implementer)', { window: row(100, 2, 'claude.exe', 'claude', 0) }, 'left'],
    'a live co-pilot': [() => setCoPilot(ticket().id, true), /^a co-pilot is working on itm_/],
  };
  for (const [name, [work, why, given, forced = 'closed']] of Object.entries(works)) {
    await t.test(name, async (t) => {
      const pc = computer(t);
      pc.session(100, given);
      work(pc);
      const { lines, code } = await stop({}, pc.deps);
      const said = lines[0].replace(/^left harbour: /, '');
      if (why instanceof RegExp) assert.match(said, why);
      else assert.equal(said, why);
      assert.deepEqual([pc.killed, code], [[], 1]);

      const again = await stop({ force: true }, pc.deps);
      assert.ok(again.lines[0].startsWith(`${forced} harbour`), again.lines[0]);
      assert.equal(pc.killed[0], forced === 'closed' ? 100 : undefined);
    });
  }

  for (const [name, work] of [
    ['an agent from before the window', (pc) => agent(pc.ago(5000))],
    ['an agent that ended', (pc) => agent(pc.ago(60), pc.ago(30))],
    ['a landing of another repository', () => landing('running', path.resolve('/work/quay'))],
  ]) {
    await t.test(`${name} is not this session's work`, async (t) => {
      const pc = computer(t);
      pc.session(100);
      work(pc);
      const { lines, code } = await stop({}, pc.deps);
      assert.deepEqual([lines[0], code], ['closed harbour', 0]);
    });
  }
});

test('the deck goes last', async (t) => {
  const kept = {
    'a landing in flight': [() => landing('running', path.resolve('/work/quay')), 'left the deck: a landing is running'],
    'a claude the deck started': [(pc) => pc.table.push(row(500, DECK, 'claude.exe', 'claude -p', 20)), /^left the deck: an agent it started is still running/],
    'a recorded lander a restarted deck did not start': [(pc) => {
      pc.table.push(row(501, 1, 'claude.exe', 'claude -p', 20));
      writeLander(REPO, { pid: 501, startedAt: pc.ago(20), lastMoveAt: pc.ago(20), moveless: 0 });
    }, /^left the deck: an agent it started is still running/],
    'a self-right a restarted deck did not start': [(pc) => {
      pc.table.push(row(502, 1, 'claude.exe', 'claude -p', 20));
      const { id } = openRight(REPO, { kind: 'problem', branch: 'ann-pilot', base: 'a'.repeat(40), text: 'the total is off by one' }, { addWorktree: () => {} });
      noteRight(id, { type: 'started', role: 'fix', round: 1, pid: 502, at: pc.ago(20) });
    }, 'left the deck: an agent it started is still running (process 502)'],
  };
  for (const [name, [given, line]] of Object.entries(kept)) {
    await t.test(name, async (t) => {
      const pc = computer(t);
      pc.session(100);
      given(pc);
      const { lines, code } = await stop({ force: true }, pc.deps);
      assert.equal(lines[0], 'closed harbour');
      if (line instanceof RegExp) assert.match(lines[1], line);
      else assert.equal(lines[1], line);
      assert.deepEqual([pc.killed, code], [[100], 0]);
    });
  }

  await t.test('a deck that cannot be told apart', async (t) => {
    const pc = computer(t);
    const { lines } = await stop({}, { ...pc.deps, deckPid: async () => undefined });
    assert.deepEqual([lines, pc.killed], [['left the deck: could not tell which process runs it'], []]);
  });

  await t.test('the deck on the configured port, only when this store names it', async (t) => {
    const pc = computer(t);
    delete pc.deps.deckPid;
    const server = http.createServer((_, res) => res.end(JSON.stringify({ pid: DECK }))).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.closeAllConnections(); server.close(); });
    const { port } = server.address();
    const before = process.env.PILOT_DECK_PORT;
    process.env.PILOT_DECK_PORT = String(port);
    t.after(() => (before === undefined ? delete process.env.PILOT_DECK_PORT : (process.env.PILOT_DECK_PORT = before)));
    assert.deepEqual([(await stop({}, pc.deps)).lines, pc.killed], [['left the deck: could not tell which process runs it'], []], "another store's deck");

    fs.writeFileSync(path.join(storeDir(), 'deck.pid'), `${DECK} ${port}`);
    assert.deepEqual([(await stop({}, pc.deps)).lines, pc.killed], [['stopped the deck'], [DECK]]);
  });
});

test('the exit code says whether an update goes through', async (t) => {
  await t.test('nothing open and no deck', async (t) => {
    const pc = computer(t, { deckUp: false });
    assert.deepEqual(await stop({}, pc.deps), { lines: ['Nothing to stop. Run `pilot update` now.'], code: 0 });
  });

  await t.test('only the deck', async (t) => {
    assert.deepEqual(await stop({}, computer(t).deps), { lines: ['stopped the deck'], code: 0 });
  });

  for (const [name, seams] of [['its parents', { self: 300 }], ['its environment, the chain of parents broken', { self: 301, env: { CLAUDE_PID: '100' } }]]) {
    await t.test(`its own session, known by ${name}`, async (t) => {
      const pc = computer(t);
      pc.session(100);
      pc.table.push(row(300, 100, 'node.exe', 'node bin/pilot.mjs stop', 1));
      const { lines, code } = await stop({ force: true }, { ...pc.deps, ...seams });
      assert.deepEqual([lines[0], pc.killed, code], ['left harbour: this command runs inside it; close it by hand', [], 1]);
    });
  }

  await t.test('one closes and one is still up after 10 s', async (t) => {
    const pc = computer(t, { stays: [200, 201] });
    pc.session(100);
    pc.session(200, { repo: path.resolve('/work/quay') });
    const { lines, code } = await stop({}, pc.deps);
    assert.deepEqual([lines, code], [['closed harbour', 'could not close quay: it is still running; close it by hand', 'left the deck: a session is still open'], 1]);
    assert.deepEqual(pc.killed, [100, 200], 'its client is not ended under a window that stays');
  });

  await t.test('a client that outlives its window is ended by itself', async (t) => {
    const pc = computer(t, { stays: [101], deckUp: false });
    pc.session(100);
    assert.equal((await stop({}, pc.deps)).code, 1);
    assert.deepEqual(pc.killed, [100, 101]);
  });
});

test('asking for help stops nothing', async (t) => {
  for (const [args, code] of [[['--help'], 0], [['--now'], 2], [['--force', '--now'], 2], [['--help', '--force'], 2]]) {
    const pc = computer(t);
    pc.session(100);
    const said = [];
    const say = (text) => said.push(text);
    assert.equal(await main(args, { ...pc.deps, stdout: say, stderr: say }), code, args.join(' '));
    assert.match(said.join(''), /^usage: pilot stop \[--force\]/);
    assert.deepEqual([pc.killed, pc.reads], [[], 0]);
  }
});
