/**
 * `bench-deck.mjs --replay` (deck-in-memory S1, spec 10): a stretch of a working day against a scratch deck, and how long
 * that deck was frozen. The method is the redesign analysis's own (`drive.mjs`, logbook of 2026-12-23), so its numbers compare:
 *
 * - the daemon runs on a seeded copy of the store and can start no process and signal none (`NO_CHILDREN`);
 * - 8 `deck_wait`s are parked, and 1.4 requests a second come in the mix `MIX`;
 * - 12 presses per 100 s land on the largest open chat, and one client shows it, refetching the thread on `changed`;
 * - a cheap ping goes out 50 ms after the last answer. A ping over 50 ms found the deck frozen, for as long as it took.
 *
 * The copy is written as the version 4 `deck.json` it is read as, never through this tree's store: the served tree does
 * its own take-over at its start, so one bench serves a tree with a database and a tree without.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { KIND_CHAT, KIND_CREW_HANDOFF, KIND_GATE2, KIND_HANDOFF, isOpen } from '../deck/items.mjs';
import { readMachine, rootsOf } from '../deck/machine.mjs';
import { decodePath } from '../deck/store-codec.mjs';

const FROZEN_MS = 50;
const WAITS = 8;
const PER_SECOND = 1.4;
const PRESSES_PER_100S = 12;
const SETTLE_MS = 4000;
const START_MS = 120_000;
const ASK_MS = 60_000;
/** How long after the round a press may still be shown, before it counts as this long and is named. */
const SHOWN_MS = 15_000;

/** The time the deck was frozen, in ms per 100 s: the sum of `pings` over 50 ms, over `secs`. */
export function frozenPer100s(pings, secs) {
  if (pings.length === 0) throw new Error('no ping was answered, so nothing says how long the deck froze');
  const frozen = pings.filter((ms) => ms > FROZEN_MS).reduce((sum, ms) => sum + ms, 0);
  return Math.round((frozen * 100) / secs);
}

/** `deck` with its items and records `n` times over: each copy's threads under ids of their own, which that copy's items and records name. */
export function timesStore(deck, n) {
  if (!Number.isInteger(n) || n < 1) throw new Error('--times is a whole number from 1');
  const ids = new Set(deck.items.map((item) => item.id));
  let last = 0;
  const unused = () => {
    let id;
    do id = `itm_${(last++).toString(16).padStart(12, '0')}`;
    while (ids.has(id));
    return id;
  };
  const items = [...deck.items];
  const records = [...(deck.records ?? [])];
  for (let copy = 1; copy < n; copy += 1) {
    const renamed = new Map([...ids].map((id) => [id, unused()]));
    const copied = (list) => JSON.parse(JSON.stringify(list).replace(/itm_[0-9a-f]{12}/g, (id) => renamed.get(id) ?? id));
    items.push(...copied(deck.items));
    records.push(...copied(deck.records ?? []));
  }
  return { ...deck, items, records };
}

// Loaded into the daemon with --import, its workers included: no child ever starts (no git, no lander, no session, no
// process list) and no process is signalled, only asked after. Each start fails as a missing program does.
const NO_CHILDREN = `import cp from 'node:child_process';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import { PassThrough } from 'node:stream';
const refused = () => Object.assign(new Error('bench: no children'), { code: 'ENOENT' });
cp.spawnSync = () => ({ status: 1, error: refused(), stdout: '', stderr: '', signal: null, pid: 0, output: [null, '', ''] });
cp.execSync = cp.execFileSync = () => { throw refused(); };
cp.spawn = cp.execFile = cp.exec = cp.fork = (...args) => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), ref() {}, unref() {}, kill() {} });
  const done = args.at(-1);
  setImmediate(() => {
    if (typeof done === 'function') return done(refused(), '', '');
    child.emit('error', refused());
    child.emit('close', 1);
  });
  return child;
};
const kill = process.kill.bind(process);
process.kill = (pid, signal) => { if (signal !== 0) throw refused(); return kill(pid, 0); };
syncBuiltinESMExports();`;

/** What a day's hooks, status lines and crew ask of the deck, by weight. */
const MIX = [
  ['runs', 5, (ask) => ask('GET', '/api/runs?live=1')],
  ['health', 3, (ask) => ask('GET', '/api/health')],
  ['deck_read', 1, (ask, repo) => ask('POST', '/api/tool', { name: 'deck_read', arguments: { repo, author: 'pilot:pilot' } })],
  ['record', 1, (ask, repo) => ask('GET', `/api/record?repo=${encodeURIComponent(repo)}`)],
  ['heartbeat', 1, (ask, repo, turn) => ask('POST', '/api/agents', { agentId: `a${turn % 8}`, agentType: 'pilot:pilot-explorer', cwd: repo })],
];
const BAG = MIX.flatMap((each) => Array(each[1]).fill(each));
const WAITERS = ['pilot', 'pilot-qa', 'pilot-architect', 'pilot-problem-analyst'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const p50 = (values) => Math.round([...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]);

/** The copy in `dir` the daemon runs on, and the chat the presses land on, with its repository's path here. */
function copyFor(store, dir, times, seedCopy) {
  const deck = JSON.parse(fs.readFileSync(store, 'utf8'));
  if (!Array.isArray(deck.items)) throw new Error(`${store} holds no threads: after a take-over, name the deck.v4-<day>.json kept beside it`);
  seedCopy(deck);
  for (const item of deck.items.filter((each) => [KIND_GATE2, KIND_HANDOFF, KIND_CREW_HANDOFF].includes(each.kind) && isOpen(each))) {
    Object.assign(item, { resolvedAt: new Date().toISOString(), resolution: 'bench' });
  }
  const sizeOf = (item) => JSON.stringify(item).length;
  const chat = deck.items.filter((item) => item.kind === KIND_CHAT && isOpen(item) && item.repo).sort((a, b) => sizeOf(b) - sizeOf(a))[0];
  if (!chat) throw new Error(`${store} holds no open chat of a repository to press on`);
  const grown = timesStore(deck, times);
  fs.writeFileSync(path.join(dir, 'deck.json'), `${JSON.stringify(grown, null, 2)}\n`);
  // The recorded sessions become the bench's own process: as many runs to judge whichever sessions the user has open.
  const machine = readMachine(path.dirname(store));
  const sessions = Object.fromEntries(Object.entries(machine.sessions).map(([run, session]) => [run, { ...session, pid: process.pid }]));
  fs.writeFileSync(path.join(dir, 'machine.json'), JSON.stringify({ ...machine, sessions, landingPids: {} }));
  return { chat: chat.id, repo: decodePath(chat.repo, rootsOf(machine, os.homedir(), process.platform)), items: grown.items.length };
}

/** `ask(method, route, body)` on the deck at `port`, each on a connection of its own as a hook's is; status 0 is no answer. */
function asker(port, secret) {
  return (method, route, body) =>
    new Promise((resolve) => {
      const start = performance.now();
      const answer = (status, text = '') => resolve({ status, text, ms: performance.now() - start });
      const form = body instanceof URLSearchParams;
      const type = body && { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' };
      const request = http.request({ host: '127.0.0.1', port, method, path: route, agent: false, timeout: ASK_MS, headers: { authorization: `Bearer ${secret}`, ...type } }, (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => answer(response.statusCode, Buffer.concat(chunks).toString('utf8')));
        response.on('error', () => answer(0));
      });
      request.on('timeout', () => request.destroy());
      request.on('error', () => answer(0));
      request.end(body && (form ? body.toString() : JSON.stringify(body)));
    });
}

/** The machine's processor time so far, all programs: `{ busy, all }`. */
function cpuTime() {
  const times = os.cpus().map((cpu) => cpu.times);
  const all = times.flatMap(Object.values).reduce((sum, ms) => sum + ms, 0);
  return { busy: all - times.reduce((sum, { idle }) => sum + idle, 0), all };
}

/** One round against the deck at `port`; `alive()` throws once that deck has gone. */
async function round({ port, secret, chat, repo, secs, alive }) {
  const ask = asker(port, secret);
  let over = false;
  const [asked, bad] = [{}, {}];
  const check = (name, answer, expected = 200) => {
    if (over) return answer;
    asked[name] = (asked[name] ?? 0) + 1;
    if (answer.status === expected) return answer;
    const key = `${name} ${answer.status || 'no answer'}`;
    bad[key] = (bad[key] ?? 0) + 1;
    return answer;
  };
  let [views503, viewed] = [0, false];

  // The client: one view at a time, again when a change came in meanwhile. Its 503s count from the deck's first moment.
  const presses = [];
  let owed = true;
  const stream = http.get({ host: '127.0.0.1', port, path: '/events', agent: false, headers: { authorization: `Bearer ${secret}` } }, (response) => {
    if (response.statusCode !== 200) return check('events', { status: response.statusCode });
    response.on('data', (chunk) => {
      if (chunk.includes('changed')) owed = true;
    });
    response.on('error', () => {});
    response.on('close', () => check('events', { status: 0 }));
  });
  stream.on('error', () => check('events', { status: 0 }));
  const query = new URLSearchParams({ screen: 'thread', id: chat, run: repo });
  const following = (async () => {
    while (!over) {
      if (!owed) {
        await sleep(3);
        continue;
      }
      owed = false;
      const view = await ask('GET', `/api/view?${query}`);
      if (view.status === 503) views503 += 1;
      else check('view', view);
      if (view.status === 200) {
        viewed = true;
        for (const press of presses) if (press.shown === undefined && view.text.includes(press.text)) press.shown = performance.now() - press.at;
        continue;
      }
      owed = true; // a client shown nothing asks again
      await sleep(250);
    }
  })();

  const parked = Array.from({ length: WAITS }, async (_, at) => {
    while (!over) {
      check('deck_wait', await ask('POST', '/api/tool', { name: 'deck_wait', arguments: { repo, author: `pilot:${WAITERS[at % WAITERS.length]}`, since: 9_999_999, timeout: 25_000 } }));
      await sleep(50);
    }
  });

  const timers = [];
  try {
    for (const start = performance.now(); !viewed; await sleep(100)) {
      alive();
      if (performance.now() - start > START_MS) throw new Error(`no view was answered in ${START_MS / 1000} s (503: ${views503}, others: ${JSON.stringify(bad)})`);
    }
    await sleep(SETTLE_MS);

    const [began, before] = [performance.now(), cpuTime()];
    const pings = [];
    let pinging = true;
    const pinger = (async () => {
      while (pinging) {
        pings.push(check('ping', await ask('GET', '/api/nope'), 404).ms); // a page no tree has: the cheapest answer each gives
        await sleep(FROZEN_MS);
      }
    })();
    let [turn, unanswered] = [0, 0];
    timers.push(setInterval(() => {
      const [name, , send] = BAG[(turn * 5) % BAG.length];
      unanswered += 1;
      void send(ask, repo, turn).then((answer) => {
        unanswered -= 1;
        check(name, answer);
      });
      turn += 1;
    }, 1000 / PER_SECOND));
    timers.push(setInterval(() => {
      const press = { text: `bench-press-${presses.length + 1}-end`, at: performance.now() };
      presses.push(press);
      void ask('POST', '/reply', new URLSearchParams({ id: chat, text: press.text })).then((answer) => {
        if (check('press', answer, 303).status === 303) press.saved = answer.ms; // one refused was never saved, however fast
      });
    }, 100_000 / PRESSES_PER_100S));
    await sleep(secs * 1000);
    timers.forEach(clearInterval);
    pinging = false;
    await pinger; // one still out was sent in the round: its freeze is the round's
    const [took, after] = [(performance.now() - began) / 1000, cpuTime()];
    alive();
    const unheard = Object.keys(bad).filter((key) => key.startsWith('ping '));
    if (unheard.length > 0) throw new Error(`a ping got no 404, so its time says nothing of a freeze: ${JSON.stringify(bad)}`);

    const waiting = () => presses.filter((press) => press.shown === undefined || press.saved === undefined);
    for (const start = performance.now(); waiting().length + unanswered > 0 && performance.now() - start < SHOWN_MS; ) await sleep(50);
    const late = waiting().length;
    const until = (press, name) => press[name] ?? performance.now() - press.at;
    const health = await ask('GET', '/api/health');
    alive();
    const { rss } = JSON.parse(health.text || '{}');
    if (!Number.isInteger(rss)) throw new Error(`/api/health answered ${health.status} with no rss`);
    return {
      frozen: frozenPer100s(pings, took),
      worst: Math.round(Math.max(...pings)),
      shown: p50(presses.map((press) => until(press, 'shown'))),
      saved: p50(presses.map((press) => until(press, 'saved'))),
      views503,
      rss: Math.round(rss / 1e6),
      load: Math.round((100 * (after.busy - before.busy)) / (after.all - before.all)),
      late,
      presses: presses.length,
      unanswered,
      asked,
      bad,
    };
  } finally {
    over = true;
    timers.forEach(clearInterval);
    stream.destroy();
    void Promise.allSettled([following, ...parked]); // they end with the daemon, which the caller stops next
  }
}

/** The `--replay` mode: one round on a copy of `store`, `times` its size, served by the `daemon` file of the tree measured. */
export async function replay({ store, daemon: entry, times, secs, log }, { seedCopy, daemonEnv, freePort }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-replay-'));
  const logFile = path.join(dir, 'deck.log');
  let daemon = null;
  try {
    const { chat, repo, items } = copyFor(store, dir, times, seedCopy);
    const port = await freePort();
    daemon = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(NO_CHILDREN)}`, entry, '--leash', String(process.pid), '--leash-dir', dir], {
      env: { ...daemonEnv(dir, port), PILOT_USAGE_FILE: path.join(dir, 'context-usage-state.json') },
      stdio: 'ignore',
      windowsHide: true,
    });
    const alive = () => {
      if (daemon.exitCode === null && daemon.signalCode === null) return;
      const said = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-5).join('\n') : 'it left no deck.log';
      throw new Error(`the scratch daemon stopped (${daemon.exitCode ?? daemon.signalCode}):\n${said}`);
    };
    for (const start = performance.now(); (await asker(port, '')('GET', '/api/health')).status !== 200; await sleep(100)) {
      alive();
      if (performance.now() - start > START_MS) throw new Error(`the scratch daemon did not answer on ${port} in ${START_MS / 1000} s`);
    }
    const secret = fs.readFileSync(path.join(dir, 'deck.secret'), 'utf8').trim();
    console.log(`store ${path.basename(store)} x${times}: ${items} items; ${secs} s; daemon ${entry}`);
    const seen = await round({ port, secret, chat, repo, secs, alive });
    console.log(`frozen per 100 s ${seen.frozen}  worst ${seen.worst}  press to view p50 ${seen.shown}  press save p50 ${seen.saved}  views 503 ${seen.views503}  rss ${seen.rss}  load ${seen.load}`);
    console.log(`answered: ${Object.entries(seen.asked).map(([name, n]) => `${name} ${n}`).join(', ')}`);
    if (seen.late > 0) console.log(`${seen.late} of ${seen.presses} presses were not saved and shown ${SHOWN_MS / 1000} s after the round: each counts as the time it had waited`);
    if (seen.unanswered > 0) console.log(`${seen.unanswered} requests of the mix were still unanswered ${SHOWN_MS / 1000} s after the round`);
    if (Object.keys(seen.bad).length > 0) console.log(`not answered as asked: ${Object.entries(seen.bad).map(([name, n]) => `${name} x${n}`).join(', ')}`);
  } finally {
    if (daemon !== null && daemon.exitCode === null && daemon.signalCode === null) {
      daemon.kill();
      await new Promise((resolve) => daemon.once('exit', resolve));
    }
    try {
      if (log !== undefined && fs.existsSync(logFile)) fs.copyFileSync(logFile, log);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}
