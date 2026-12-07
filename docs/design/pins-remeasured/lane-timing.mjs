#!/usr/bin/env node
// pins-remeasured S2, behaviour 4 (spec 3; L4): twenty real starts of the session-start lane against the worst
// path, a deck that refuses until 2.9 s after the hook is spawned and then answers every call 1.4 s after it
// arrives, with one open hand-off for the start's directory. Each run is timed from spawn to exit, which is what
// the host's 5 s hook timeout counts. Prints `run <i> <ms>` per run, a `miss run <i>` line saying whether an
// undelivered hand-off was left open or claimed, then `max <ms>` and `delivered <n>/<runs>`. Exits 1 on a claimed,
// undelivered hand-off (a loss) or a run at or over 5 s; an open miss is said again by the next start.
//
//   node docs/design/pins-remeasured/lane-timing.mjs [runs]
//
// The deck is this process; every run gets a scratch HOME and repository of its own, so no claim, audit or
// pickup file of the user's is touched, and the hook never reaches the real deck on 4321.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'hooks', 'session-handoff.js');
const LISTENS_AT_MS = 2900;
const ANSWERS_AFTER_MS = 1400;
const HANDOFF_ID = 'itm_5100de0d11e0';
const RUNS = Number(process.argv[2] || 20);
const KILL_AFTER_MS = 10000;

if (!Number.isInteger(RUNS) || RUNS <= 0) {
  console.error('usage: lane-timing.mjs [runs], runs a positive integer');
  process.exit(2);
}

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** The late, slow deck for one run: returns `stop()`. */
function lateSlowDeck(port, repo) {
  const item = { id: HANDOFF_ID, kind: 'handoff', title: 'Handoff', body: 'Stash at docs/x.md.', repo };
  const timers = new Set();
  const server = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        response.writeHead(200, { 'content-type': 'application/json' });
        if (request.method === 'GET' && request.url.startsWith('/api/runs')) return response.end(JSON.stringify({ runs: [] }));
        if (request.method === 'GET') return response.end(JSON.stringify({ record: null, yellow: null, lanes: null, owed: null }));
        const text = JSON.stringify({ url: 'http://127.0.0.1:0', seq: 1, total: 1, items: [item] });
        response.end(JSON.stringify({ content: [{ type: 'text', text }] }));
      }, ANSWERS_AFTER_MS);
      timers.add(timer);
    });
  });
  const listening = setTimeout(() => server.listen(port, '127.0.0.1'), LISTENS_AT_MS);
  return function stop() {
    clearTimeout(listening);
    for (const timer of timers) clearTimeout(timer);
    if (!server.listening) return Promise.resolve();
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
}

async function oneRun() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-s2-timing-home-'));
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-s2-timing-repo-'));
  const port = await freePort();
  const env = { ...process.env, HOME: home, USERPROFILE: home, PILOT_DECK_PORT: String(port) };
  delete env.CLAUDE_PROJECT_DIR;

  const started = performance.now();
  const stop = lateSlowDeck(port, repo);
  let child;
  let kill;
  try {
    child = spawn(process.execPath, [HOOK], { env, stdio: ['pipe', 'pipe', 'ignore'] });
    // A hook that hangs is killed (this script's own child) and reported by its exit, never waited on for good.
    kill = setTimeout(() => child.kill(), KILL_AFTER_MS);
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stdin.end(JSON.stringify({
      session_id: '2600840c-2a13-45b7-87fc-0000000000d4',
      transcript_path: path.join(os.tmpdir(), 'transcript.jsonl'),
      cwd: repo,
      hook_event_name: 'SessionStart',
      source: 'clear',
    }));
    const code = await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', (exit, signal) => resolve(signal || exit));
    });
    const ms = Math.round(performance.now() - started);
    // The hook's claim is a `handoff-*.claim` file under the scratch HOME: taken but not said is the one loss.
    const claimed = fs.readdirSync(home, { recursive: true }).some((file) => /^handoff-.*\.claim$/.test(path.basename(String(file))));
    return { ms, code, claimed, delivered: out.includes('--- end ' + HANDOFF_ID + ' ---') };
  } finally {
    clearTimeout(kill);
    await stop();
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

const HOST_TIMEOUT_MS = 5000;
let max = 0;
let delivered = 0;
let lost = 0;
for (let i = 1; i <= RUNS; i += 1) {
  const run = await oneRun();
  max = Math.max(max, run.ms);
  if (run.delivered) delivered += 1;
  console.log('run ' + i + ' ' + run.ms + (run.code === 0 ? '' : ' exit ' + run.code));
  if (run.delivered) continue;
  // Not delivered and not claimed leaves the hand-off open for the next start: a miss, not a loss.
  if (run.claimed) lost += 1;
  console.log('miss run ' + i + (run.claimed ? ' claimed, not delivered (a loss)' : ' open, not claimed (no loss)'));
}
console.log('max ' + max);
console.log('delivered ' + delivered + '/' + RUNS);
if (lost > 0 || max >= HOST_TIMEOUT_MS) process.exitCode = 1;
