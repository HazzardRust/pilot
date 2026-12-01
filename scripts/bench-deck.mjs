#!/usr/bin/env node
/**
 * The deck's speed bench (deck-ui-keyboard-speed spec 4, L6): the three numbers of spec 4 off one run,
 * so a before and an after are measured the same way rather than timed by hand.
 *
 *   node scripts/bench-deck.mjs --store <deck.json> [--waits 5] [--runs 5]
 *   -> view <ms>  reply <ms>  press-to-refetch <ms>  parses/change <n>
 *
 * `--store` is only ever read: it is copied (with the `machine.json` beside it, if any) into a temp
 * directory, and a daemon from this tree is started on that copy, on a free port, never the user's 4321.
 * Every landing in the copy is dropped first, so the scratch daemon starts none on a real repository.
 * `--waits` waits are parked on a repository no reply names, so each change wakes them without
 * answering them. Each run is one reply on the copy's first chat, pressed as the Rune deck does:
 * the POST, the `changed` event, then the view fetched again.
 *
 * view is the median `GET /api/view?screen=home`; reply the median `POST /reply`; press-to-refetch
 * the median from the press to the refetched view; parses/change the median count of `deck.json`
 * reads the view and the waits made per change (a preload counts reads whose stack runs through the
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

const DAEMON = fileURLToPath(new URL('../deck/daemon.mjs', import.meta.url));
const PARSE_MARK = 'bench-deck-parse';
const OTHER_MARK = 'bench-deck-other-read';
const READER = /view[\\/]reads\.mjs|repliesSince|store-snapshot\.mjs/;

// Loaded into the daemon with --import: marks every read of deck.json a view or a wait made.
const PRELOAD = `import fs from 'node:fs';
Error.stackTraceLimit = 60;
const open = fs.openSync;
fs.openSync = function (file, flags, ...rest) {
  // The callers only: the first frame is this module, whose data: URL spells out the pattern itself.
  const callers = String(file).endsWith('deck.json') && (flags === undefined || flags === 'r') ? new Error().stack.split('\\n').slice(2).join('\\n') : '';
  if (callers) process.stderr.write(${READER}.test(callers) ? '${PARSE_MARK}\\n' : '${OTHER_MARK}\\n');
  if (callers && process.env.BENCH_DECK_TRACE) process.stderr.write('DBG ' + callers.split('\\n').slice(0, 8).map((s) => s.trim().split(' (')[0]).join(' < ') + '\\n');
  return open.call(this, file, flags, ...rest);
};`;

function argsOf(argv) {
  const given = { waits: 5, runs: 5 };
  for (let at = 0; at < argv.length; at += 2) {
    const [flag, value] = [argv[at], argv[at + 1]];
    if (flag === '--store') given.store = value;
    else if (flag === '--waits' || flag === '--runs') given[flag.slice(2)] = Number(value);
    else throw new Error(`unknown flag ${flag}`);
  }
  if (typeof given.store !== 'string') throw new Error('usage: node scripts/bench-deck.mjs --store <deck.json> [--waits 5] [--runs 5]');
  if (!Number.isInteger(given.waits) || given.waits < 0 || !Number.isInteger(given.runs) || given.runs < 1) {
    throw new Error('--waits is a whole number from 0 and --runs from 1');
  }
  return given;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

/** The copy the daemon runs on, with every landing dropped so it starts none. */
function copyStore(store) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-deck-'));
  const deck = JSON.parse(fs.readFileSync(store, 'utf8'));
  for (const item of deck.items ?? []) delete item.landing;
  fs.writeFileSync(path.join(dir, 'deck.json'), JSON.stringify(deck));
  const machine = path.join(path.dirname(store), 'machine.json');
  if (fs.existsSync(machine)) fs.copyFileSync(machine, path.join(dir, 'machine.json'));
  const chat = deck.items.find((item) => item?.kind === 'chat' && typeof item.id === 'string');
  if (!chat) throw new Error(`${store} holds no chat to reply on`);
  return { dir, chat: chat.id, items: deck.items.length };
}

async function main() {
  const { store, waits, runs } = argsOf(process.argv.slice(2));
  const { dir, chat, items } = copyStore(store);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const daemon = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(PRELOAD)}`, DAEMON], {
    env: { ...process.env, PILOT_DECK_DIR: dir, PILOT_DECK_PORT: String(port), PILOT_DECK_NO_OPEN: '1' },
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  let parses = 0;
  let others = 0;
  let errors = '';
  let partial = '';
  daemon.stderr.setEncoding('utf8');
  daemon.stderr.on('data', (chunk) => {
    const lines = (partial + chunk).split('\n');
    partial = lines.pop();
    for (const line of lines.map((each) => each.trim())) {
      if (line === PARSE_MARK) parses += 1;
      else if (line === OTHER_MARK) others += 1;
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
        if (!(await fetch(`${base}/api/view?screen=home`, { headers: { authorization: `Bearer ${secret}` } })).ok) secret = null;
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

    // The parked waits: on a repository no reply names, so a change wakes each one and none returns.
    for (let wait = 0; wait < waits; wait += 1) {
      const hangup = new AbortController();
      hangups.push(hangup);
      const args = { author: 'qa', repo: path.join(dir, 'no-such-repo'), untaken: true };
      fetch(`${base}/api/tool`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'deck_wait', arguments: args }), signal: hangup.signal }).catch(() => {});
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
    const perChange = [];
    const otherPerChange = [];
    for (let run = 0; run < runs; run += 1) {
      const [counted, otherCounted] = [parses, others];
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
      perChange.push(parses - counted);
      otherPerChange.push(others - otherCounted);
    }

    const ms = (value) => Math.round(value);
    console.log(`store ${path.basename(store)}: ${items} items, ${(fs.statSync(store).size / 1e6).toFixed(2)} MB; ${waits} waits, ${runs} runs`);
    console.log(`view ${ms(median(views))}  reply ${ms(median(replies))}  press-to-refetch ${ms(median(presses))}  parses/change ${median(perChange)}`);
    console.log(`other store reads/change ${median(otherPerChange)} (the reply's own writer and the daemon's change hooks; BENCH_DECK_TRACE=1 names each)`);
  } finally {
    for (const hangup of hangups) hangup.abort();
    daemon.kill();
    await new Promise((resolve) => (daemon.exitCode !== null ? resolve() : daemon.once('exit', resolve)));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

main().catch((err) => {
  console.error(`bench-deck: ${err.message}`);
  process.exitCode = 1;
});
