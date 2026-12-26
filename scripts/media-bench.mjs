#!/usr/bin/env node
/**
 * The media bench (deck-media S9, spec 7): does the deck slow down with many media on its threads?
 *
 *   node scripts/media-bench.mjs --store <deck dir> --media 0|500 --runs 30
 *   -> home p50 <ms> p90 <ms>   thread p50 <ms> p90 <ms>   media-get p50 <ms>   deck.json bytes <n>
 *
 * `--store` is only ever read: its `deck.json`, `machine.json` and month archives are copied into a temp directory, that
 * copy gets `--media` generated files spread over its busiest threads (the bytes under `media/`, one descriptor per file
 * in a reply's `files`, as `ingest` and `addReply` leave them), and a daemon of this tree runs on the copy on a free port,
 * never the user's 4321. It is stopped by its pid and the copy removed. `media-get` is n/a with `--media 0`.
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { storeBytes, storeText } from '../deck/store-text.mjs';

const DAEMON = fileURLToPath(new URL('../deck/daemon.mjs', import.meta.url));
const THREADS = 10; // the media spread over this many threads: the ones with the most replies
const PER_REPLY = 4; // a reply takes at most four files
const FILE_BYTES = 64 * 1024; // each generated file
const WARMUP = 3;
const ID = /^itm_[0-9a-f]{12}$/;
// A 1x1 PNG; the generated files are this, zero-padded to FILE_BYTES.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sorted = (values) => [...values].sort((a, b) => a - b);
const round = (value) => Math.round(value * 10) / 10;
/** p50 is the median and p90 the nearest rank, of `values` in ms. */
export const summary = (values) => {
  const ordered = sorted(values);
  const mid = Math.floor(ordered.length / 2);
  const p50 = ordered.length % 2 === 1 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2;
  return { p50: round(p50), p90: round(ordered[Math.ceil(0.9 * ordered.length) - 1]) };
};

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
function copyStore(store, dir) {
  const from = path.resolve(store);
  const text = storeText(from);
  if (text === null) throw new Error(`no readable store in ${from}`);
  const deck = JSON.parse(text);
  for (const item of deck.items ?? []) delete item.landing;
  for (const name of fs.readdirSync(from)) {
    if (name === 'machine.json' || /^deck\.archive-.*\.json$/.test(name)) fs.copyFileSync(path.join(from, name), path.join(dir, name));
  }
  return deck;
}

/** The owner of an item's media, as `media-route.mjs` names it: its ticket when it has one, else the item itself. */
const ownerOf = (item) => (ID.test(String(item.ticket)) ? item.ticket : item.id);

/**
 * Write `count` generated files under `<dir>/media/` and a reply per four of them on the busiest threads. The same thread
 * is first with any count, so a run of 0 and a run of 500 time the same one. Returns the file URLs and the thread to read.
 */
function seed(dir, deck, count) {
  const threads = [...deck.items].sort((a, b) => (b.replies?.length ?? 0) - (a.replies?.length ?? 0) || a.id.localeCompare(b.id)).slice(0, THREADS);
  if (threads.length === 0) throw new Error('the store holds no thread to put media on');
  const urls = [];
  const bytes = Buffer.concat([PNG, Buffer.alloc(FILE_BYTES - PNG.length)]);
  for (let made = 0; made < count; ) {
    const thread = threads[(made / PER_REPLY) % threads.length | 0];
    const owner = ownerOf(thread);
    fs.mkdirSync(path.join(dir, 'media', owner), { recursive: true });
    const files = [];
    for (let each = 0; each < PER_REPLY && made < count; each += 1, made += 1) {
      const id = `med_${crypto.randomBytes(6).toString('hex')}`;
      const url = `/media/${owner}/${id}.png`;
      fs.writeFileSync(path.join(dir, 'media', owner, `${id}.png`), bytes);
      files.push({ id, type: 'image/png', name: `bench-${made + 1}.png`, bytes: bytes.length, url });
      urls.push(url);
    }
    deck.seq = (deck.seq ?? 0) + 1;
    (thread.replies ??= []).push({ from: 'pilot', author: 'pilot', text: 'bench media', repliedAt: new Date().toISOString(), seq: deck.seq, files });
  }
  return { urls, thread: threads[0].id };
}

async function timeAll(runs, call) {
  for (let warm = 0; warm < WARMUP; warm += 1) await call(warm);
  const took = [];
  for (let run = 0; run < runs; run += 1) {
    const start = performance.now();
    await call(run);
    took.push(performance.now() - start);
  }
  return summary(took);
}

/** Seeds a scratch copy of `store` with `media` files, runs a daemon on it and times home, thread and a media GET `runs` times. */
export async function benchMedia({ store, media, runs }) {
  if (!Number.isInteger(media) || media < 0 || !Number.isInteger(runs) || runs < 1) throw new Error('media is a whole number from 0 and runs from 1');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-bench-'));
  let daemon = null;
  try {
    const deck = copyStore(store, dir);
    const { urls, thread } = seed(dir, deck, media);
    // Written whole and compact for 0 as for 500, so the byte count differs by the descriptors alone.
    fs.writeFileSync(path.join(dir, 'deck.json'), JSON.stringify(deck));
    const bytes = storeBytes(dir);

    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    let errors = '';
    daemon = spawn(process.execPath, [DAEMON], {
      // NO_START: a signed gate2 in the copy would otherwise start a lander in the user's real repository; the lander
      // records (`lander-*.json`) are not copied, so no real pid is named either.
      env: { ...process.env, PILOT_DECK_DIR: dir, PILOT_DECK_PORT: String(port), PILOT_DECK_NO_OPEN: '1', PILOT_DECK_NO_START: '1' },
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    daemon.stderr.setEncoding('utf8');
    daemon.stderr.on('data', (chunk) => {
      errors = (errors + chunk).slice(-2000);
    });

    let secret = null;
    for (let tries = 0; secret === null; tries += 1) {
      if (daemon.exitCode !== null || daemon.signalCode !== null) throw new Error(`the scratch daemon exited before it answered:\n${errors}`);
      if (tries > 300) throw new Error(`the scratch daemon did not answer on ${port}:\n${errors}`);
      await sleep(100);
      try {
        secret = fs.readFileSync(path.join(dir, 'deck.secret'), 'utf8').trim();
        if (!(await fetch(`${base}/api/view?screen=home`, { headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(5000) })).ok) secret = null;
      } catch {
        secret = null;
      }
    }
    const headers = { authorization: `Bearer ${secret}`, origin: base };
    const get = async (route) => {
      const response = await fetch(`${base}${route}`, { headers, signal: AbortSignal.timeout(30_000) });
      const body = Buffer.from(await response.arrayBuffer());
      if (response.status !== 200) throw new Error(`${route} answered ${response.status}`);
      return body;
    };

    const threadRoute = `/api/view?screen=thread&id=${encodeURIComponent(thread)}`;
    // Honest numbers: a thread view that carries none of the descriptors would time a view without them.
    const seen = (await get(threadRoute)).toString('utf8');
    if (media > 0 && !seen.includes('/media/')) throw new Error(`the thread view of ${thread} carries no media descriptor, so it would be timed without them`);

    const home = await timeAll(runs, () => get('/api/view?screen=home'));
    const threadTimes = await timeAll(runs, () => get(threadRoute));
    const mediaGet = urls.length === 0 ? null : await timeAll(runs, (at) => get(urls[at % urls.length]));
    return { home, thread: threadTimes, mediaGet, storeBytes: bytes };
  } finally {
    if (daemon?.pid) daemon.kill();
    if (daemon && daemon.exitCode === null && daemon.signalCode === null) await new Promise((resolve) => daemon.once('exit', resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function argsOf(argv) {
  const given = { media: 0, runs: 30 };
  for (let at = 0; at < argv.length; at += 2) {
    const [flag, value] = [argv[at], argv[at + 1]];
    if (value === undefined) throw new Error(`${flag} takes a value`);
    if (flag === '--store') given.store = value;
    else if (flag === '--media' || flag === '--runs') given[flag.slice(2)] = Number(value);
    else throw new Error(`unknown flag ${flag}`);
  }
  if (typeof given.store !== 'string') throw new Error('usage: node scripts/media-bench.mjs --store <deck dir> --media 0|500 --runs 30');
  return given;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const found = await benchMedia(argsOf(process.argv.slice(2)));
  console.log(`home p50 ${found.home.p50} p90 ${found.home.p90}`);
  console.log(`thread p50 ${found.thread.p50} p90 ${found.thread.p90}`);
  console.log(`media-get p50 ${found.mediaGet ? found.mediaGet.p50 : 'n/a'}`);
  console.log(`deck.json bytes ${found.storeBytes}`);
}
