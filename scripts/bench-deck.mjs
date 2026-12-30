#!/usr/bin/env node
/**
 * The deck's speed bench (deck-ui-keyboard-speed spec 4, L6): the three numbers of spec 4 off one run,
 * so a before and an after are measured the same way rather than timed by hand.
 *
 *   node scripts/bench-deck.mjs --store <deck.json> [--waits 5] [--runs 5] [--clients 20] [--root <tree>]
 *   -> view <ms>  reply <ms>  press-to-refetch <ms>  parses/change main=<n> worker=<n>
 *   -> with --clients: clients <n>  views/s <median>  worst health <ms>  worst 401 <ms>  rss <MB>
 *   node scripts/bench-deck.mjs --press [--presses 10] [--gap 2500] --store <deck.json> [--root <tree>]
 *   -> per client press-to-refreshed median/max <ms>  health max <ms>  parses/press main=<n>
 *   -> health per press <ms each>  max over presses 2-N <ms>
 *   -> before press 1 <ms>  held by <name> <ms>  and  slowest press <n> <ms>  held by <name> <ms>   (off deck.log)
 *   node scripts/bench-deck.mjs --record --repo <dir> --store <deck.json> [--root <tree>]
 *   -> record median <ms>  health max <ms>  (30 s: record every 2 s, health every 100 ms)
 *
 * `--record` (deck-store-speed spec 6) replaces the runs: for 30 s, `GET /api/record?repo=<dir>` every 2 s (the next
 * starting at once if one ran over) while `/api/health` is pinged every 100 ms; no write is made, so a tree that
 * shares one parse across record asks reads the store once.
 *
 *   node scripts/bench-deck.mjs --crew [--agents 5] [--polls 16] --store <deck.json> [--root <tree>]
 *   -> crew agents <n> notices <n>  polls <n> notices <n>   (from /api/health notices)
 *
 *   node scripts/bench-deck.mjs --replay --store <deck.json> [--root <tree>] [--times 1] [--secs 45]
 *   -> frozen per 100 s <ms>  worst <ms>  press to view p50 <ms>  press save p50 <ms>  views 503 <n>  rss <MB>  load <%>
 *
 * `--replay` (deck-in-memory S1) is `bench-replay.mjs`: a working day's requests, on the store `--times` its size.
 * A parse is counted as an open of `deck.json`, so a tree that keeps its threads elsewhere and leaves a marker there
 * reads `n/a`, never 0.
 *
 * `--crew` (wait-notices spec 1, 2) counts what a waiting crew costs the pages, off the daemon's own tally and
 * with no parked waits. The agents phase: `--agents` heartbeats a second apart at 0, 120 and 240 s, as agents
 * waiting in 2-minute rounds call a tool, counted as `roster-*` notices up to 1 s after the last. The polls
 * phase: `--polls` 2 s `deck_wait`s one after another, each re-held 1 s after it returns, counted as `wait-*`
 * notices up to 11 s after the last return, past the release grace. It runs about 5 minutes.
 *
 * `--press` (press-read-once spec 2, 3) replaces the runs: four clients, each on its own `/events` stream as an open
 * view holds one (the Rune thread view, the Rune home view, page `/` and page `/thread/<chat>`), refetch on every
 * `changed`, one fetch at a time, again once more if a change came in mid-fetch. `--presses` replies on the chat
 * `--gap` ms apart while `/api/health` is pinged every 100 ms. press-to-refreshed is from the press's POST to the
 * end of the client's first refetch begun after it; parses/press the median main-thread parses per press.
 * It is measured with what once froze the deck (deck-never-blocks S6): a run no deck has judged, and a recorded lander
 * only the process list can place, a sleeping process of the bench's own. Pings start before anything asks for a view.
 * `--log <file>` keeps the daemon's `deck.log` there, in any mode.
 *
 * `--store` is only ever read: it is copied (with the `machine.json` beside it, if any) into a temp
 * directory, and a daemon is started on that copy, on a free port, never the user's 4321. The daemon
 * is `deck/daemon.mjs` of `--root` (default: this tree), so one bench measures a before tree and an
 * after tree the same way (deck-view-worker L8). The tree must honour `PILOT_DECK_DIR` and
 * `PILOT_DECK_PORT`, or its daemon would run on the user's own store and port.
 *
 * `--clients n` adds the concurrent bench (deck-view-worker spec 2 and 4): 3 reps of n views fired at
 * once, while `/api/health` and an unauthorised `/api/view` (a 401) are pinged one after another
 * throughout. views/s is the median of the reps' n / elapsed; worst health and worst 401 the slowest
 * ping over all reps; rss the largest `/api/health` rss read after each rep.
 * `seedCopy` first drops every landing, lander and session of the copy and closes its signed gate2s, so the scratch
 * daemon starts nothing on a real repository and asks after no process of the user's.
 * `--waits` waits are parked on a repository no reply names, so each change wakes them without
 * answering them. Each run is one reply on the copy's first chat, pressed as the Rune deck does:
 * the POST, the `changed` event, then the view fetched again.
 *
 * view is the median `GET /api/view?screen=home`; reply the median `POST /reply`; press-to-refetch
 * the median from the press to the refetched view; parses/change the median count of `deck.json`
 * reads the view and the waits made per change, on the main thread and in the view worker apart, since
 * each holds its own snapshot (deck-view-worker L5). A worker inherits the preload through `execArgv`,
 * and a tree without a worker prints worker=0. (A preload counts reads whose stack runs through the
 * view's reads, `repliesSince` or the shared store snapshot; every other read is counted on a line of its
 * own, and `BENCH_DECK_TRACE=1` prints each read's callers). The daemon is stopped by its pid and the
 * copy removed.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { KIND_GATE2, SIGN_OFF, chosenOf, repoKey } from '../deck/items.mjs';
import { readMachine, rootsOf, writeMachine } from '../deck/machine.mjs';
import { newRun } from '../deck/runs.mjs';
import { toStored } from '../deck/store-codec.mjs';
import { readDeck, storeFile } from '../deck/store-core.mjs';
import { hostPlatform } from '../hooks/lib/platform.js';
import { replay } from './bench-replay.mjs';

const THIS_TREE = fileURLToPath(new URL('..', import.meta.url));
const PARSE_MARK = 'bench-deck-parse';
const OTHER_MARK = 'bench-deck-other-read';
const READER = /view[\\/]reads\.mjs|repliesSince|store-snapshot\.mjs/;
const REPS = 3;

// Loaded into the daemon with --import: marks every read of deck.json a view or a wait made, and the
// thread that made it.
const PRELOAD = `import fs from 'node:fs';
import { isMainThread } from 'node:worker_threads';
Error.stackTraceLimit = 60;
const open = fs.openSync;
const thread = isMainThread ? 'main' : 'worker';
fs.openSync = function (file, flags, ...rest) {
  // The callers only: the first frame is this module, whose data: URL spells out the pattern itself.
  const callers = String(file).endsWith('deck.json') && (flags === undefined || flags === 'r') ? new Error().stack.split('\\n').slice(2).join('\\n') : '';
  if (callers) process.stderr.write(${READER}.test(callers) ? '${PARSE_MARK} ' + thread + '\\n' : '${OTHER_MARK} ' + thread + '\\n');
  if (callers && process.env.BENCH_DECK_TRACE) process.stderr.write('DBG ' + callers.split('\\n').slice(0, 8).map((s) => s.trim().split(' (')[0]).join(' < ') + '\\n');
  return open.call(this, file, flags, ...rest);
};`;

function argsOf(argv) {
  const given = { waits: 5, runs: 5, clients: 0, root: THIS_TREE, press: false, record: false, presses: 10, gap: 2500, crew: false, agents: 5, polls: 16, replay: false, times: 1, secs: 45 };
  for (let at = 0; at < argv.length; at += 2) {
    const [flag, value] = [argv[at], argv[at + 1]];
    if (flag === '--press' || flag === '--record' || flag === '--crew' || flag === '--replay') {
      given[flag.slice(2)] = true;
      at -= 1; // a switch: it takes no value
      continue;
    }
    if (value === undefined) throw new Error(`${flag} takes a value`);
    if (flag === '--store' || flag === '--root' || flag === '--repo' || flag === '--log') given[flag.slice(2)] = value;
    else if (['--waits', '--runs', '--clients', '--presses', '--gap', '--agents', '--polls', '--times', '--secs'].includes(flag)) given[flag.slice(2)] = Number(value);
    else throw new Error(`unknown flag ${flag}`);
  }
  const modes = ['press', 'record', 'crew', 'replay'].filter((mode) => given[mode]);
  if (modes.length > 1) throw new Error(`${modes.map((mode) => `--${mode}`).join(' and ')} are separate benches: pick one`);
  if (!Number.isInteger(given.agents) || given.agents < 1 || given.agents > 50 || !Number.isInteger(given.polls) || given.polls < 1 || given.polls > 100) {
    throw new Error('--agents is a whole number from 1 to 50 and --polls from 1 to 100');
  }
  if (!Number.isInteger(given.times) || given.times < 1 || given.times > 20 || !Number.isInteger(given.secs) || given.secs < 10 || given.secs > 600) {
    throw new Error('--times is a whole number from 1 to 20 and --secs from 10 to 600');
  }
  if (!Number.isInteger(given.presses) || given.presses < 1 || !Number.isInteger(given.gap) || given.gap < 0) {
    throw new Error('--presses is a whole number from 1 and --gap a whole number of ms from 0');
  }
  if (typeof given.store !== 'string') throw new Error('usage: node scripts/bench-deck.mjs --store <deck.json> [--waits 5] [--runs 5] [--clients 20] [--press [--presses 10] [--gap 2500]] [--crew [--agents 5] [--polls 16]] [--record --repo <dir>] [--replay [--times 1] [--secs 45]] [--root <tree>] [--log <file>]');
  if (!Number.isInteger(given.waits) || given.waits < 0 || !Number.isInteger(given.runs) || given.runs < 1) {
    throw new Error('--waits is a whole number from 0 and --runs from 1');
  }
  if (!Number.isInteger(given.clients) || given.clients < 0 || given.clients > 200) throw new Error('--clients is a whole number from 0 to 200');
  if (given.record && typeof given.repo !== 'string') throw new Error('--record asks for the record of --repo <dir>');
  if (given.log !== undefined && fs.existsSync(given.log)) throw new Error(`--log ${given.log} is there already`);
  // --root names a pilot checkout; only its deck/daemon.mjs is run, as a file, never through a shell.
  given.daemon = path.join(path.resolve(given.root), 'deck', 'daemon.mjs');
  if (!fs.statSync(given.daemon, { throwIfNoEntry: false })?.isFile()) throw new Error(`--root ${given.root} holds no deck/daemon.mjs`);
  return given;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `count` as printed: `n/a` when the deck served in `dir` keeps its threads elsewhere, since only opens of `deck.json` are counted. */
export const parsesIn = (dir, count) => (Array.isArray(JSON.parse(fs.readFileSync(path.join(dir, 'deck.json'), 'utf8')).items) ? count : 'n/a');

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * `deck`, as `readDeck` answers it, made safe to run a daemon on and changed in place: no landing, no signed gate2 left
 * open, no lander and no session of the user's. With `runPid` and `lander`, one run under that pid and that lander on
 * record, both in the newest gate2's repository, since the lander tick asks about no other.
 */
export function seedCopy(deck, { runPid, lander } = {}) {
  for (const item of deck.items) {
    delete item.landing;
    if (item?.kind === KIND_GATE2 && chosenOf(item) === SIGN_OFF) item.resolvedAt = new Date().toISOString();
  }
  // A copied pid is the user's own: the daemon would judge it, or kill a lander whose copied record reads idle.
  deck.runs = (deck.runs ?? []).map(({ pid, session, lastSeenAt, ...run }) => run);
  deck.landers = {};
  if (runPid === undefined && lander === undefined) return deck;
  const repo = deck.items.findLast((item) => item?.kind === KIND_GATE2 && typeof item.repo === 'string')?.repo;
  if (repo === undefined) throw new Error('the store holds no gate2, so no tick would ask after the recorded lander');
  deck.runs.push(newRun({ repo, pid: runPid }));
  deck.landers[repoKey(repo)] = lander;
  return deck;
}

/** The copy the daemon runs on, seeded by `seedCopy`; none is left behind when it cannot be made. */
function copyStore(store, seeds) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-deck-'));
  try {
    fs.copyFileSync(store, path.join(dir, 'deck.json'));
    const machine = path.join(path.dirname(store), 'machine.json');
    if (fs.existsSync(machine)) fs.copyFileSync(machine, path.join(dir, 'machine.json'));
    process.env.PILOT_DECK_DIR = dir;
    if (path.dirname(storeFile()) !== dir) throw new Error(`the store is ${storeFile()}, not the copy in ${dir}`);
    const deck = seedCopy(readDeck(), seeds);
    // Back as the version 4 file it was read as: no database is held open here, and an older `--root` reads it too.
    const own = readMachine(dir);
    const { stored, machine: seeded } = toStored(deck, rootsOf(own, os.homedir(), hostPlatform()));
    writeMachine(dir, { ...own, ...seeded });
    fs.writeFileSync(storeFile(), `${JSON.stringify(stored, null, 2)}\n`);
    const chat = deck.items.find((item) => item?.kind === 'chat' && typeof item.id === 'string');
    if (!chat) throw new Error(`${store} holds no chat to reply on`);
    return { dir, chat: chat.id, items: deck.items.length };
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    throw err;
  }
}

/** A process that only sleeps, to stand on record as the lander. It ends with the bench's own end of its stdin, whatever ends the bench. */
function sleeper() {
  const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  child.unref();
  child.stdin.unref();
  return child;
}

/** The longest hold `log` names, as `{ ms, name }`, or null. */
function longestHold(log) {
  const holds = [...log.matchAll(/^\[deck\] \S+ held (\d+) ms by ([^,]+), /gm)].map(([, ms, name]) => ({ ms: Number(ms), name }));
  return holds.reduce((longest, hold) => (longest === null || hold.ms > longest.ms ? hold : longest), null);
}

/**
 * REPS reps of `clients` views fired at once, with `/api/health` and an unauthorised view pinged one
 * after another, each on its own loop, until the rep's views are all in. Every ping must answer its
 * expected status, or the bench fails rather than timing an error.
 */
async function underLoad(base, headers, clients) {
  const view = `${base}/api/view?screen=home`;
  const ping = async (url, status, init) => {
    const start = performance.now();
    // A wedged daemon fails the bench rather than hanging it.
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
    await response.arrayBuffer();
    if (response.status !== status) throw new Error(`${url} answered ${response.status}, not ${status}`);
    return performance.now() - start;
  };
  const rates = [];
  let [health, unauthorised, rss] = [0, 0, 0];
  for (let rep = 0; rep < REPS; rep += 1) {
    let loading = true;
    const pinging = async (url, status, init) => {
      let worst = 0;
      while (loading) worst = Math.max(worst, await ping(url, status, init));
      return worst;
    };
    // Settled from the start, so a ping that fails while the views load is no unhandled rejection.
    const pinged = Promise.allSettled([pinging(`${base}/api/health`, 200), pinging(view, 401)]);
    const start = performance.now();
    const views = Promise.all(Array.from({ length: clients }, () => ping(view, 200, { headers })));
    const [loaded] = await Promise.allSettled([views]);
    const elapsed = performance.now() - start;
    loading = false;
    const settled = await pinged;
    const failed = [loaded, ...settled].find((each) => each.status === 'rejected');
    if (failed) throw failed.reason;
    rates.push(clients / (elapsed / 1000));
    const [worstHealth, worstUnauthorised] = settled.map((each) => each.value);
    health = Math.max(health, worstHealth);
    unauthorised = Math.max(unauthorised, worstUnauthorised);
    const reading = await (await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(30_000) })).json();
    if (!Number.isInteger(reading.rss)) throw new Error(`/api/health carried no rss: ${JSON.stringify(reading)}`);
    rss = Math.max(rss, reading.rss);
  }
  return { rate: median(rates), health, unauthorised, rss };
}

/** The daemon's notices so far, summed over the sources whose names start with `prefix`. */
async function noticesFrom(base, prefix) {
  const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`/api/health answered ${response.status}`);
  const { notices } = await response.json();
  return Object.entries(notices ?? {}).reduce((sum, [source, { sent }]) => (source.startsWith(prefix) ? sum + sent : sum), 0);
}

/** The `--crew` mode: a crew beating in 2-minute rounds, then a wait re-polled, each counted off the tally. */
async function crewBench(base, headers, dir, { agents, polls }) {
  const json = { ...headers, 'content-type': 'application/json' };
  const post = async (url, body) => {
    const response = await fetch(url, { method: 'POST', headers: json, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    await response.arrayBuffer();
    if (response.status >= 400) throw new Error(`${url} answered ${response.status}`);
  };
  const crewRepo = path.join(dir, 'crew-repo');
  const started = performance.now();
  const at = (ms) => sleep(Math.max(ms - (performance.now() - started), 0));

  const rosterBefore = await noticesFrom(base, 'roster-');
  for (const round of [0, 120_000, 240_000]) {
    for (let agent = 0; agent < agents; agent += 1) {
      await at(round + agent * 1000);
      await post(`${base}/api/agents`, { agentId: `crew${agent}`, agentType: 'pilot:pilot-implementer', cwd: crewRepo });
    }
  }
  await sleep(1000);
  const rosterSent = (await noticesFrom(base, 'roster-')) - rosterBefore;

  const waitBefore = await noticesFrom(base, 'wait-');
  for (let poll = 0; poll < polls; poll += 1) {
    if (poll > 0) await sleep(1000);
    await post(`${base}/api/tool`, { name: 'deck_wait', arguments: { author: 'qa', repo: path.join(dir, 'poll-repo'), untaken: true, timeout: 2000 } });
  }
  await sleep(11_000);
  const waitSent = (await noticesFrom(base, 'wait-')) - waitBefore;
  console.log(`crew agents ${agents} notices ${rosterSent}  polls ${polls} notices ${waitSent}   (from /api/health notices)`);
}

/** The `--press` mode: four refetching clients, `presses` replies `gap` ms apart, health pinged throughout. */
async function pressBench(base, headers, chat, parses, hangups, { presses, gap, logFile }) {
  const id = encodeURIComponent(chat);
  const clients = {
    'rune-thread': `${base}/api/view?screen=thread&id=${id}`,
    'rune-home': `${base}/api/view?screen=home`,
    'page-home': `${base}/`,
    'page-thread': `${base}/thread/${id}`,
  };
  let pressedAt = null;
  const refreshed = Object.fromEntries(Object.keys(clients).map((name) => [name, []]));
  // A client or ping that fails is held here and thrown between presses, never an unhandled rejection that would
  // leave the scratch daemon running.
  let failed = null;
  const fail = (err) => {
    failed ??= err;
  };
  let pinging = true;
  // The slowest ping per press, by the press under way when it was sent (press-read-once S3): press 1 alone may be cold,
  // and 0 is the stretch before it.
  let current = 0;
  const worstOf = Array.from({ length: presses + 1 }, () => 0);
  // Where deck.log stood as each stretch began, since its lines carry no time.
  const logLength = () => fs.statSync(logFile, { throwIfNoEntry: false })?.size ?? 0;
  const logAt = [logLength()];
  const pinger = (async () => {
    let worst = 0;
    while (pinging) {
      const start = performance.now();
      const during = current;
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(30_000) });
      await response.arrayBuffer();
      if (response.status !== 200) throw new Error(`/api/health answered ${response.status}`);
      const took = performance.now() - start;
      worst = Math.max(worst, took);
      worstOf[during] = Math.max(worstOf[during], took);
      await sleep(100);
    }
    return worst;
  })().catch((err) => {
    fail(err);
    return 0;
  });

  for (const [name, url] of Object.entries(clients)) {
    const stream = new AbortController();
    hangups.push(stream);
    const events = await fetch(`${base}/events`, { headers, signal: stream.signal });
    if (!events.ok) throw new Error(`/events answered ${events.status} for ${name}`);
    const state = { busy: false, again: false, counted: null };
    const refetch = async () => {
      if (state.busy) {
        state.again = true;
        return;
      }
      state.busy = true;
      do {
        state.again = false;
        const since = pressedAt;
        const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
        await response.arrayBuffer();
        if (response.status >= 400) throw new Error(`${name} refetch answered ${response.status}`);
        // The first refetch begun after this press is what the client shows it by.
        if (since !== null && state.counted !== since) {
          state.counted = since;
          refreshed[name].push(performance.now() - since);
        }
      } while (state.again);
      state.busy = false;
    };
    const reader = events.body.getReader();
    void (async () => {
      for (;;) {
        const { done, value } = await reader.read().catch(() => ({ done: true }));
        if (done) return;
        if (new TextDecoder().decode(value).includes('changed')) await refetch();
      }
    })().catch(fail);
  }
  await sleep(500);

  const mainParses = () => parses.main + parses.otherMain;
  const perPress = [];
  const replies = [];
  for (let press = 0; press < presses; press += 1) {
    if (failed) throw failed;
    const counted = mainParses();
    logAt.push(logLength());
    current = press + 1;
    pressedAt = performance.now();
    const body = new URLSearchParams({ id: chat, text: `bench press ${press + 1}` });
    const response = await fetch(`${base}/reply`, { method: 'POST', headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' }, body, redirect: 'manual' });
    await response.arrayBuffer();
    if (response.status >= 400) throw new Error(`press ${press + 1} answered ${response.status}`);
    replies.push(performance.now() - pressedAt);
    await sleep(gap);
    perPress.push(mainParses() - counted);
  }
  pinging = false;
  const health = await pinger;
  if (failed) throw failed;

  const ms = (value) => Math.round(value);
  for (const [name, times] of Object.entries(refreshed)) {
    if (times.length < presses) throw new Error(`${name} refreshed after ${times.length} of ${presses} presses`);
    console.log(`press ${name}  press-to-refreshed median ${ms(median(times))}  max ${ms(Math.max(...times))}`);
  }
  console.log(`health max ${ms(health)}  parses/press ${parsesIn(path.dirname(logFile), `main=${median(perPress)}`)}  reply median ${ms(median(replies))}  (${presses} presses ${gap} ms apart)`);
  const later = presses > 1 ? `  max over presses 2-${presses} ${ms(Math.max(...worstOf.slice(2)))}` : '';
  console.log(`health per press ${worstOf.slice(1).map(ms).join(' ')}${later}`);
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile) : Buffer.alloc(0);
  const say = (name, stretch) => {
    const holder = longestHold(log.subarray(logAt[stretch], logAt[stretch + 1]).toString('utf8'));
    console.log(`${name} ${ms(worstOf[stretch])}  ${holder ? `held by ${holder.name} ${holder.ms}` : 'no hold over 200 ms in deck.log'}`);
  };
  const slowest = worstOf.indexOf(Math.max(...worstOf.slice(1)), 1);
  say('before press 1', 0);
  say(`slowest press ${slowest}`, slowest);
  // The change notices by source over the run (press-read-once S2): which sent, and which carried no store write.
  const { notices } = await (await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(30_000) })).json();
  console.log(`notices ${JSON.stringify(notices ?? {})}`);
}

/** The `--record` mode: `GET /api/record?repo=` every 2 s for 30 s, `/api/health` every 100 ms beside it. */
async function recordBench(base, headers, repo, parses, dir) {
  const [seconds, every, ping] = [30, 2000, 100];
  const fetched = async (url, init) => {
    const start = performance.now();
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
    await response.arrayBuffer();
    if (response.status !== 200) throw new Error(`${url} answered ${response.status}`);
    return performance.now() - start;
  };
  const end = performance.now() + seconds * 1000;
  // Both loops are settled together, so one that fails leaves no unhandled rejection and stops the other.
  let failed = null;
  const pinger = (async () => {
    let worst = 0;
    while (failed === null && performance.now() < end) {
      worst = Math.max(worst, await fetched(`${base}/api/health`));
      await sleep(ping);
    }
    return worst;
  })().catch((err) => {
    failed ??= err;
    return 0;
  });
  const records = [];
  const counted = parses.main + parses.otherMain;
  try {
    while (failed === null && performance.now() < end) {
      const took = await fetched(`${base}/api/record?repo=${encodeURIComponent(repo)}`, { headers });
      records.push(took);
      await sleep(Math.max(0, every - took));
    }
  } catch (err) {
    failed ??= err;
  }
  const health = await pinger;
  if (failed) throw failed;
  const ms = (value) => Math.round(value);
  console.log(`record median ${ms(median(records))}  health max ${ms(health)}  (${records.length} record asks, ${parsesIn(dir, parses.main + parses.otherMain - counted)} main-thread store reads)`);
}

// NO_START: a signed gate2 in the copied store would otherwise start a lander in the user's real repository.
export function daemonEnv(dir, port) {
  return { ...process.env, PILOT_DECK_DIR: dir, PILOT_DECK_PORT: String(port), PILOT_DECK_NO_OPEN: '1', PILOT_DECK_NO_START: '1' };
}

async function main() {
  const given = argsOf(process.argv.slice(2));
  if (given.replay) return replay(given, { seedCopy, daemonEnv, freePort });
  const { store, waits, runs, clients, daemon: entry, press, record, repo, presses: pressCount, gap, crew, agents, polls, log } = given;
  const lander = press ? sleeper() : null;
  const at = new Date().toISOString();
  const { dir, chat, items } = copyStore(store, press ? { runPid: process.pid, lander: { pid: lander.pid, startedAt: at, lastMoveAt: at, moveless: 0 } } : {});
  const logFile = path.join(dir, 'deck.log');
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const daemon = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(PRELOAD)}`, entry], {
    env: daemonEnv(dir, port),
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  const parses = { main: 0, worker: 0, otherMain: 0 };
  let others = 0;
  let errors = '';
  let partial = '';
  daemon.stderr.setEncoding('utf8');
  daemon.stderr.on('data', (chunk) => {
    const lines = (partial + chunk).split('\n');
    partial = lines.pop();
    for (const line of lines.map((each) => each.trim())) {
      if (line === `${PARSE_MARK} main`) parses.main += 1;
      else if (line === `${PARSE_MARK} worker`) parses.worker += 1;
      else if (line.startsWith(OTHER_MARK)) {
        others += 1;
        if (line === `${OTHER_MARK} main`) parses.otherMain += 1; // `--press` counts every main-thread parse
      }
      else if (line.startsWith('DBG')) console.log(line);
      else if (line !== '') errors += `${line}\n`;
    }
  });
  const hangups = [];
  try {
    let secret = null;
    for (let tries = 0; secret === null; tries += 1) {
      if (tries > 300) throw new Error(`the scratch daemon did not answer on ${port}:\n${errors}`);
      await sleep(100);
      try {
        secret = fs.readFileSync(path.join(dir, 'deck.secret'), 'utf8').trim();
        // `--press` asks for no view until it pings, since the first one judges the seeded run.
        const ready = press ? '/api/health' : '/api/view?screen=home';
        if (!(await fetch(`${base}${ready}`, { headers: { authorization: `Bearer ${secret}` } })).ok) secret = null;
      } catch {
        secret = null;
      }
    }
    const headers = { authorization: `Bearer ${secret}`, origin: base };
    const timed = async (call) => {
      const start = performance.now();
      const response = await call();
      await response.arrayBuffer();
      if (response.status >= 400) throw new Error(`${response.url} answered ${response.status}`);
      return performance.now() - start;
    };
    const view = () => fetch(`${base}/api/view?screen=home`, { headers });

    if (crew) {
      console.log(`store ${path.basename(store)}: ${items} items; no parked waits; daemon ${entry}`);
      return await crewBench(base, headers, dir, { agents, polls });
    }

    // The parked waits: on a repository no reply names, so a change wakes each one and none returns.
    for (let wait = 0; wait < waits; wait += 1) {
      const hangup = new AbortController();
      hangups.push(hangup);
      const args = { author: 'qa', repo: path.join(dir, 'no-such-repo'), untaken: true };
      fetch(`${base}/api/tool`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'deck_wait', arguments: args }), signal: hangup.signal }).catch(() => {});
    }

    if (press) {
      console.log(`store ${path.basename(store)}: ${items} items, ${(fs.statSync(store).size / 1e6).toFixed(2)} MB; ${waits} waits; daemon ${entry}`);
      return await pressBench(base, headers, chat, parses, hangups, { presses: pressCount, gap, logFile });
    }
    if (record) {
      console.log(`store ${path.basename(store)}: ${items} items, ${(fs.statSync(store).size / 1e6).toFixed(2)} MB; ${waits} waits; daemon ${entry}`);
      return await recordBench(base, headers, repo, parses, dir);
    }

    // The change stream, as the Rune deck holds it: each press is followed by the next `changed`.
    const stream = new AbortController();
    hangups.push(stream);
    const events = await fetch(`${base}/events`, { headers, signal: stream.signal });
    const reader = events.body.getReader();
    let pending = null;
    void (async () => {
      for (;;) {
        const { done, value } = await reader.read().catch(() => ({ done: true }));
        if (done) return;
        if (new TextDecoder().decode(value).includes('changed') && pending) pending();
      }
    })();
    await sleep(500);

    const views = [];
    for (let run = 0; run < runs; run += 1) views.push(await timed(view));

    const replies = [];
    const presses = [];
    const perChange = { main: [], worker: [] };
    const otherPerChange = [];
    for (let run = 0; run < runs; run += 1) {
      const [counted, otherCounted] = [{ ...parses }, others];
      const changed = new Promise((resolve) => {
        pending = resolve;
      });
      const start = performance.now();
      const body = new URLSearchParams({ id: chat, text: `bench reply ${run + 1}` });
      replies.push(await timed(() => fetch(`${base}/reply`, { method: 'POST', headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' }, body, redirect: 'manual' })));
      await changed;
      pending = null;
      await timed(view);
      presses.push(performance.now() - start);
      await sleep(750); // every wait has read the change before the next press
      perChange.main.push(parses.main - counted.main);
      perChange.worker.push(parses.worker - counted.worker);
      otherPerChange.push(others - otherCounted);
    }

    const ms = (value) => Math.round(value);
    console.log(`store ${path.basename(store)}: ${items} items, ${(fs.statSync(store).size / 1e6).toFixed(2)} MB; ${waits} waits, ${runs} runs; daemon ${entry}`);
    console.log(`view ${ms(median(views))}  reply ${ms(median(replies))}  press-to-refetch ${ms(median(presses))}  parses/change ${parsesIn(dir, `main=${median(perChange.main)} worker=${median(perChange.worker)}`)}`);
    console.log(`other store reads/change ${parsesIn(dir, median(otherPerChange))} (the reply's own writer and the daemon's change hooks; BENCH_DECK_TRACE=1 names each)`);
    if (clients > 0) {
      const { rate, health, unauthorised, rss } = await underLoad(base, headers, clients);
      console.log(`clients ${clients}  views/s ${rate.toFixed(1)}  worst health ${ms(health)}  worst 401 ${ms(unauthorised)}  rss ${Math.round(rss / 1024 / 1024)}`);
    }
  } finally {
    for (const hangup of hangups) hangup.abort();
    daemon.kill();
    lander?.kill();
    await new Promise((resolve) => (daemon.exitCode !== null ? resolve() : daemon.once('exit', resolve)));
    try {
      if (log !== undefined && fs.existsSync(logFile)) fs.copyFileSync(logFile, log);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`bench-deck: ${err.message}`);
    process.exitCode = 1;
  });
}
