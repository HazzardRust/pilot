/**
 * A scratch deck (audit-f1-f7 L6): an agent's own deck on its own port, its store a fresh dir
 * under the temp directory, spawned detached the way `ensureDaemon` spawns the real one. Not
 * `ensureDaemon` itself, which would reuse the user's deck on 4321. The registry file lets a
 * later `--stop` kill only a deck this module started (L7), never one found by a sweep.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { json } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';

import { bearer } from '../hooks/lib/deck-secret.js';
import { openFile } from './launch.mjs';
import { sessionPid } from './leash.mjs';
import { isScratchDir, recordFields, recordTicket } from './runs.mjs';
import { MAX_BUNDLE_BYTES, placePlans, unpackBundle } from './store-bundle.mjs';
import { markGone, printable } from './store-gone.mjs';
import { DAEMON_FLAGS, DECK_HOST, DECK_PORT } from './tools.mjs';

const DAEMON = fileURLToPath(new URL('./daemon.mjs', import.meta.url));
// A real store (1464 items) took 6 s to answer on an idle machine and over 10 s under a test run (S3's live check),
// where an unseeded deck has taken over 10 s too.
const START_TIMEOUT_MS = 30_000;
const START_INTERVAL_MS = 100;
// `--stop` asks once, so a deck busy on a loaded machine gets far longer than a start poll, which asks again.
const STOP_HEALTH_TIMEOUT_MS = 10_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const registryFile = (pid) => path.join(os.tmpdir(), `pilot-scratch-${pid}.json`);

/** Binds `port` (0 for any) and lets it go: the port, or a rejection naming why it is not free. */
function freePort(port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', (err) =>
      reject(new Error(err.code === 'EADDRINUSE' ? `port ${port} is already held` : `port ${port}: ${err.message}`)),
    );
    probe.listen(port, DECK_HOST, () => {
      const { port: bound } = probe.address();
      probe.close(() => resolve(bound));
    });
  });
}

/**
 * The pid `/api/health` reports on `port`, or null while nothing answers there. Asked on a connection of its own, never
 * `fetch`'s pool: a pooled one the deck closed while this process was blocked fails the next request at once.
 */
async function healthPid(port, timeoutMs = 1000) {
  // `http.get` would read a missing port, or 0, as 80.
  if (!Number.isInteger(port) || port <= 0) return null;
  try {
    const response = await new Promise((resolve, reject) => {
      const options = { host: DECK_HOST, port, path: '/api/health', agent: false, signal: AbortSignal.timeout(timeoutMs) };
      http.get(options, resolve).on('error', reject);
    });
    if (response.statusCode === 200) return (await json(response)).pid;
    response.resume();
    return null;
  } catch {
    return null;
  }
}

/** Kills `pid`, waits until it is gone (Windows holds its open log until then), and removes `dir`. */
async function end(pid, dir) {
  try {
    process.kill(pid);
    for (let tries = 0; tries < 50; tries += 1) {
      await sleep(START_INTERVAL_MS);
      process.kill(pid, 0);
    }
  } catch (err) {
    if (err.code !== 'ESRCH') throw err;
  }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/**
 * Starts a scratch deck on `port` (any free one when unset) and, given `seedRun`, a run.json
 * path, shows that run on it. The record is read and checked before any deck starts, so a bad
 * one leaves nothing running (S8); a deck that started but could not be seeded is ended by L7's
 * own stop, or its pid is named in the error. Given `seedStore`, a `pilot store export` bundle,
 * its store is the deck's from the start (debugging-workflow S3): opened and held to
 * `unpackBundle`'s checks before any deck starts, and written only into the scratch dir.
 */
export async function startScratch({ port, seedRun: file, seedStore } = {}) {
  const record = file === undefined ? null : readRunRecord(file);
  const store = seedStore === undefined ? null : readStoreBundle(seedStore);
  const deck = await launch(port, store && ((dir) => writeStore(dir, store)));
  if (record) {
    try {
      await seedRun(deck, record);
    } catch (err) {
      const left = await stopScratch(deck.pid).then(() => '', (stop) => `; pid ${deck.pid} still runs: ${stop.message}`);
      throw new Error(`${err.message}${left}`);
    }
  }
  return deck;
}

/**
 * The daemon's leash (spec 1): the session and the directory it was run in; outside a session,
 * the launcher's parent, such as the shell, because the launcher exits once the deck is up. A
 * parent of 0 or 1 means the launcher is already orphaned, so no `--leash`: the daemon then
 * holds its own parent, the launcher, and fails closed rather than leashing to init.
 */
export function leashArgs(env, ppid, cwd) {
  const owner = sessionPid(env) ?? (ppid > 1 ? ppid : null);
  return [...(owner === null ? [] : ['--leash', String(owner)]), '--leash-dir', cwd];
}

/** A `pilot deck --from` daemon's leash: none on DECK_PORT, the user's deck; elsewhere a scratch deck's, since it would hold the exited CLI. */
export const fromLeash = (port, env, ppid, cwd) => (port === DECK_PORT ? [] : leashArgs(env, ppid, cwd));

/**
 * The scratch daemon's env, which every session it starts inherits: its store and its usage file both in `dir`
 * (status-line-truth L4), so neither it nor they read or write the user's `~/.claude/context-usage-state.json`.
 */
export const daemonEnv = (dir, port, env = process.env) => ({
  ...env,
  PILOT_DECK_DIR: dir,
  PILOT_DECK_PORT: String(port),
  PILOT_DECK_NO_OPEN: '1',
  PILOT_USAGE_FILE: path.join(dir, 'context-usage-state.json'),
});

/** Ports tried when none was asked for. */
const PORT_TRIES = 3;
/** The three ways daemon.mjs's `whoHolds` words a port it could not bind. */
const PORT_HELD = /\[deck\] .*(is held by another program|is already serving|was held a moment ago)/;

/** `: <line>` for the last line of the scratch `dir`'s deck.log, or nothing when there is none. */
function lastWords(dir) {
  try {
    const line = fs.readFileSync(path.join(dir, 'deck.log'), 'utf8').trim().split('\n').at(-1);
    return line ? `: ${printable(line)}` : '';
  } catch (err) {
    return err.code === 'ENOENT' ? '' : `: deck.log unreadable (${err.code})`;
  }
}

/**
 * `startAt` on a free port, or on `port`. `freePort` lets its port go before the daemon binds it, so one
 * taken in between is swapped for another, unless it was asked for.
 */
async function launch(port, seed) {
  if (port === DECK_PORT) throw new Error(`port ${port} is the user's deck; a scratch deck never takes it`);
  for (let tries = 1; ; tries += 1) {
    try {
      return await startAt(await freePort(port ?? 0), seed);
    } catch (err) {
      if (port !== undefined || tries === PORT_TRIES || !PORT_HELD.test(err.message)) throw err;
    }
  }
}

/** One daemon on `chosen`, in a fresh scratch dir that is removed when it does not come up. */
async function startAt(chosen, seed) {
  const url = `http://${DECK_HOST}:${chosen}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-scratch-'));
  try {
    seed?.(dir);
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    throw err;
  }

  const daemon = spawn(process.execPath, [...DAEMON_FLAGS, DAEMON, ...leashArgs(process.env, process.ppid, process.cwd())], {
    cwd: os.tmpdir(),
    env: daemonEnv(dir, chosen),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  let exited = null;
  daemon.on('error', (err) => (exited = err.message));
  daemon.on('exit', (code) => (exited = `it exited with code ${code}`));
  daemon.unref();

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (exited === null && Date.now() < deadline) {
    await sleep(START_INTERVAL_MS);
    // Up once it answers as our pid and has written its open file, which it does just after (deck-token A2).
    if ((await healthPid(chosen)) === daemon.pid && fs.existsSync(openFile(dir))) {
      const file = registryFile(daemon.pid);
      try {
        // Our daemon holds this pid now, so a file already there is a dead deck's: remove the path
        // itself (never a link's target), then write once with `wx` and 0o600, never through a
        // file another local user planted on a shared temp dir in between.
        fs.rmSync(file, { force: true });
        fs.writeFileSync(file, JSON.stringify({ pid: daemon.pid, port: chosen, dir }), { flag: 'wx', mode: 0o600 });
      } catch (err) {
        // Unregistered, `--stop` could never end it (L7): end it here instead.
        await end(daemon.pid, dir).catch(() => {});
        throw err;
      }
      return { url, pid: daemon.pid, dir, open: openFile(dir) };
    }
  }

  if (exited === null) daemon.kill();
  const said = lastWords(dir);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  throw new Error(`no scratch deck answered ${url}: ${exited ?? `none after ${START_TIMEOUT_MS}ms`}${said}`);
}

/**
 * Ends the scratch deck `pid` (L7): only when the registry names it and its health still reports
 * it, so a reused pid or the user's deck is refused and left alive. Then its dir and registry go.
 */
export async function stopScratch(pid) {
  const refused = new Error(`pid ${pid} is not a scratch deck`);
  let entry;
  try {
    // A regular file this user owns: a symlink or another user's file is a planted registry.
    const stat = fs.lstatSync(registryFile(pid));
    if (!stat.isFile() || (process.getuid && stat.uid !== process.getuid())) throw refused;
    entry = JSON.parse(fs.readFileSync(registryFile(pid), 'utf8'));
  } catch {
    throw refused;
  }
  // Only a dir startScratch would have made: a planted registry must not aim the rm elsewhere.
  if (entry?.pid !== pid || !isScratchDir(entry?.dir) || Number(entry.port) === DECK_PORT) throw refused;
  const answered = await healthPid(entry.port, STOP_HEALTH_TIMEOUT_MS);
  if (answered === null) throw new Error(`${refused.message}: no answer came from it`);
  if (answered !== pid) throw refused;
  await end(pid, entry.dir);
  fs.rmSync(registryFile(pid), { force: true });
}

/** The run.json at `file`, held to `deck_status`'s own rule before any deck starts (S8). */
function readRunRecord(file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${file}: a run record is a JSON object`);
  // run.json carries `principles` without its report (fundamentalist-evidence L5), which a write refuses; the scratch deck shows none.
  const { principles, ...record } = parsed;
  // A run.json from before findings became objects carries text lines, which a write refuses; they are dropped the same way.
  if (Array.isArray(record.findings) && record.findings.some((line) => typeof line === 'string')) delete record.findings;
  // run.json holds the note with its time; a write takes its words.
  if (typeof record.note?.text === 'string') record.note = record.note.text;
  if (recordFields(record) === null) throw new Error('slug: a run record names its slug');
  if (typeof record.worktree !== 'string') throw new Error('worktree: a run record names its worktree');
  return record;
}

/**
 * The bundle at `file` opened and held to `unpackBundle`'s checks, before any deck starts: a bad one throws naming
 * the check, its text made printable, since a parse error quotes the bundle's own bytes. Never `storeDir()`.
 */
function readStoreBundle(file) {
  try {
    const stat = fs.statSync(file);
    // A pipe or device reports size 0 and could be read without end.
    if (!stat.isFile()) throw new Error(`file: ${file} is not a regular file`);
    const { size } = stat;
    if (size > MAX_BUNDLE_BYTES) throw new Error(`size: ${file} is ${size} bytes, over the bound of ${MAX_BUNDLE_BYTES}`);
    return unpackBundle(fs.readFileSync(file), { maxBytes: MAX_BUNDLE_BYTES });
  } catch (err) {
    throw new Error(`--seed-store ${printable(err.message)}`);
  }
}

/**
 * The checked bundle's entries written into the fresh scratch `dir`, each refused unless it resolves under it. A
 * landing the source left running or queued reads interrupted, as `pilot store import` leaves it, and no run keeps a
 * process (a pre-split `deck.json` may still name one, which the deck reads), so the scratch deck never starts or
 * adopts the user's landing and never reaps the user's waits. The private plans go in as an import puts them.
 */
function writeStore(dir, { manifest, entries, plans }) {
  const opened = markGone(JSON.parse(entries.get('deck.json').toString('utf8')), manifest.host, new Date().toISOString());
  const unowned = ({ pid, session, lastSeenAt, ...run }) => run;
  const deck = Array.isArray(opened.runs) ? { ...opened, runs: opened.runs.map((run) => (run && typeof run === 'object' ? unowned(run) : run)) } : opened;
  const seeded = new Map(entries).set('deck.json', Buffer.from(`${JSON.stringify(deck, null, 2)}\n`, 'utf8'));
  const root = path.resolve(dir);
  for (const [name, bytes] of seeded) {
    const to = path.resolve(root, ...name.split('/'));
    if (!to.startsWith(`${root}${path.sep}`)) throw new Error(`--seed-store entry: ${printable(JSON.stringify(name))} falls outside the scratch dir`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, bytes, { flag: 'wx' });
  }
  try {
    placePlans(plans, root);
  } catch (err) {
    throw new Error(`--seed-store ${printable(err.message)}`);
  }
}

/** A POST to the scratch deck at `url`, with the secret from its own `dir` (deck-token spec 4). */
async function post({ url, dir }, route, body) {
  const response = await fetch(`${url}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...bearer(dir) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${route} answered ${response.status}: ${text}`);
  return JSON.parse(text);
}

/**
 * Shows `record` on the scratch deck at `url` through its HTTP API, never deck.json: the run
 * registers in the record's worktree under `pid` (the deck's own, so it stays live), then the
 * record goes in by `deck_status`. Every field but `worktree`, which would aim the deck's
 * run.json mirror at that checkout.
 */
async function seedRun(deck, record) {
  const { run } = await post(deck, '/api/runs', { repo: record.worktree, pid: deck.pid });
  const { worktree, ...fields } = record;
  await post(deck, '/api/tool', { name: 'deck_status', arguments: { ...fields, ticket: recordTicket(record), run: run.id } });
}
