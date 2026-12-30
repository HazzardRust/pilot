/**
 * deck-never-blocks S6 (spec 2; L14, A3): a real daemon, driven through each thing that needs git, the process list or a
 * child's stop, starts no program on its main thread, waited for or not, but through the listed two calls (usage-limit-wait spec 15). The call graph alone
 * (`sync-calls.test.mjs`) cannot say which thread runs a listed call; this does. One daemon on its own store and port.
 *
 * Nothing leaves the machine: origin is a bare repository beside the checkout, no agent starts (`no-open.mjs`), and each
 * landing is refused before `pilot land`, since origin's branch has moved past what its gate2 signed.
 */

import './no-open.mjs';
import { gitFixture } from '../../scripts/test/lib/git-fixture.mjs';
import { seed } from '../../scripts/test/lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { KIND_GATE1, KIND_GATE2, KIND_REPORT, KIND_TICKET, SIGN_OFF, isOpen } from '../items.mjs';
import { listItems, registerRun, setSlices, storeFile } from '../store.mjs';
import { noteRight, openRight } from '../rights.mjs';
import { writeLander } from '../store-landers.mjs';
import { closeStore } from '../store-rows.mjs';
import { freePort, postStored, shapedTicketBody, takeLive, withTicket } from '../testUtils.mjs';
import { ON_MAIN, RECORD_TO, isListed, recordedOffMain, recordedOnMain } from './lib/sync-calls.mjs';
import { plan } from './lib/plan-fixture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DAEMON = path.join(HERE, '..', 'daemon.mjs');
const RECORDER = pathToFileURL(path.join(HERE, 'lib', 'sync-calls.mjs')).href;
const ARTEFACT = 'docs/design/x/architecture.md';
/** Long, since a busy CI runner takes seconds to list its processes; the whole test may take several of these. */
const PATIENCE_MS = 60_000;

/** A temp folder, gone at the test's end once `before` is done; a busy Windows runner may hold a file in it a while. */
function tempFolder(t, before = async () => {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-driven-')));
  t.after(async () => {
    await before();
    closeStore(dir);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  });
  return dir;
}

/** What `look` answers once it answers anything, asked again until then. */
async function until(what, look) {
  const end = Date.now() + PATIENCE_MS;
  for (;;) {
    const seen = await look();
    if (seen) return seen;
    if (Date.now() > end) assert.fail(`${what}: not within ${PATIENCE_MS / 1000} s`);
    await sleep(50);
  }
}

/** A clone of an origin with a plan and a feature on pilot's tip. */
const aCheckout = (t) => gitFixture(t, 'sync-calls-driven', (root) => {
  const { origin, sha } = seed(root, [
    { branch: 'main', files: { 'a.txt': 'a\n' }, message: 'base' },
    { branch: 'pilot', from: 'main', files: { 'b.txt': 'b\n' }, message: 'pilot moves' },
    { branch: 'design/x', from: 'pilot', files: { [ARTEFACT]: plan() }, message: 'a plan' },
    { branch: 'feat/x', from: 'pilot', files: { 'x.txt': 'x\n' }, message: 'a feature' },
  ], { 'feat/y': 'feat/x' });
  const work = path.join(root, 'work');
  // No host, so the scan the deck starts here asks none.
  execFileSync('git', ['clone', '-q', '-c', 'pilot.host=none', origin, work], { stdio: 'pipe' });
  fs.mkdirSync(path.join(work, '.git', 'refs', 'heads', 'design'), { recursive: true });
  fs.writeFileSync(path.join(work, '.git', 'refs', 'heads', 'design', 'x'), `${sha['design/x']}\n`);
  return { origin, work, at: sha };
});

const stored = (id) => listItems().find((item) => item.id === id);

/** A ticket in `work` whose run, `slug`, has lost its worktree, with a signed gate2 at `sha` left as `landing` when one is given. */
function aGate2(work, sha, slug, landing) {
  const ticket = postStored({ kind: KIND_TICKET, title: 'Pear', body: shapedTicketBody(), repo: work, state: landing?.state === 'landed' ? 'green' : 'yellow' }).id;
  setSlices(registerRun({ repo: work, pid: process.pid }).id, [{ slice: 'S1', state: 'merged' }], undefined, { slug, ticket, worktree: path.join(work, '..', 'gone') });
  if (landing === undefined) return { ticket };
  const signature = { from: 'user', text: SIGN_OFF, repliedAt: new Date().toISOString() };
  const gate = postStored({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo: work, ticket, sha, pr: '#4', options: [SIGN_OFF], replies: [signature], landing });
  return { ticket, gate: gate.id };
}

test('a driven daemon calls nothing else on main', { timeout: 4 * PATIENCE_MS }, async (t) => {
  const { origin, work, at } = aCheckout(t);
  let daemon;
  const dir = tempFolder(t, async () => {
    if (daemon === undefined || daemon.exitCode !== null || daemon.signalCode !== null) return;
    const gone = once(daemon, 'exit');
    daemon.kill();
    await gone;
  });
  process.env.PILOT_DECK_DIR = dir;
  assert.ok(storeFile().startsWith(dir + path.sep), 'the store is this test\'s own');

  // What a start finds: a landing a restart cut off and one landed but left open, each with this process's living pid
  // where a pid is asked for; a lander on record; and runs no deck of this process saw register.
  const now = new Date().toISOString();
  const cutOff = aGate2(work, at['feat/x'], 'cut-off', { state: 'running', startedAt: now, pid: process.pid });
  const landed = aGate2(work, at['feat/x'], 'landed', { state: 'landed', at: now, sha: at['feat/x'], line: 'landed' });
  const refused = aGate2(work, at['feat/x'], 'y', { state: 'refused', at: now, startedAt: now, pid: process.pid, line: 'NOT landed: the suite is red' });
  const signed = aGate2(work, at['feat/x'], 'x');
  writeLander(work, { pid: process.pid, startedAt: now, lastMoveAt: now, moveless: 0 });
  // And a self-right whose agent, by the pid, only the list can place.
  const right = openRight(work, { kind: 'problem', branch: 'feat/x', base: at['feat/x'], text: 'the total is off by one' }, { addWorktree: () => {} });
  noteRight(right.id, { type: 'started', role: 'fix', round: 1, pid: process.pid, at: new Date(Date.now() - process.uptime() * 1000).toISOString() });
  const design = withTicket({ artefact: ARTEFACT, sha: at['design/x'], locked: 1, slices: '| S1 |', branch: 'design/x' }, work);

  const run = path.join(dir, 'sync-calls.jsonl');
  const port = await freePort();
  const { PILOT_DECK_NO_LAND: _, ...env } = process.env;
  daemon = spawn(process.execPath, ['--import', RECORDER, DAEMON, '--leash', String(process.pid)], {
    env: { ...env, PILOT_DECK_PORT: String(port), PILOT_SELF_RIGHT: '1', PILOT_SELF_RIGHT_BRANCH: 'feat/x', [RECORD_TO]: run },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  });
  const base = `http://127.0.0.1:${port}`;
  const secret = await until('the daemon answers', async () => {
    assert.equal(daemon.exitCode, null, 'the daemon is up');
    const answered = await fetch(`${base}/api/health`).then((response) => response.ok, () => false);
    return answered && fs.readFileSync(path.join(dir, 'deck.secret'), 'utf8').trim();
  });
  const headers = { authorization: `Bearer ${secret}`, origin: base };
  const post = (route, body, type) => fetch(`${base}${route}`, { method: 'POST', headers: { ...headers, ...type }, body, redirect: 'manual', signal: AbortSignal.timeout(PATIENCE_MS) });
  const tool = async (name, args) => {
    const said = await (await post('/api/tool', JSON.stringify({ name, arguments: args }), { 'content-type': 'application/json' })).json();
    return said.content?.[0]?.text ?? said.error;
  };
  /** A gate's post; git too slow for the deck's own 5 s asks for the post again, and gets it. */
  const postGate = (args) => until(`the ${args.kind} is stored`, async () => {
    const said = await tool('deck_post', args);
    const item = listItems().find((each) => each.kind === args.kind && each.ticket === args.ticket);
    if (item === undefined) assert.match(said, /post again/);
    return item;
  });

  const mainStayedFree = (name) => {
    const outside = recordedOnMain(run).filter((call) => !isListed(ON_MAIN, call));
    assert.deepEqual(outside, [], `${name}: the daemon's main thread started a program; start it through startProgram, or run it through offMain when it is waited for`);
  };
  /** Runs one step, and proves it did its blocking work: each of `sites` ran, off main, and nothing outside `ON_MAIN` on it. */
  let seen = 0;
  const step = async (name, act, ...sites) => {
    const answer = await act();
    mainStayedFree(name);
    const off = await until(`${name} runs ${sites}`, () => {
      const calls = recordedOffMain(run).slice(seen).map(({ file, fn }) => `${file} ${fn}`);
      return sites.every((site) => calls.includes(site)) && calls;
    });
    seen += off.length;
    t.diagnostic(`${name}: ${off.length} calls off main`);
    return answer;
  };
  const list = 'deck/procs.mjs defaultRun';
  const recreate = 'deck/landing.mjs gitIn';
  const settledAt = (id) => until(`${id}'s landing is refused`, () => /origin\/feat\/[xy] is at/.test(stored(id).landing?.line ?? stored(id).replies.at(-1)?.text) && stored(id).landing.state === 'refused');

  await step('start', () => until('the start sweeps', () => stored(cutOff.gate).landing.state === 'refused' && !isOpen(stored(landed.gate))), list);

  // A page that asked a listed function in place would pass the graph test, which names calls and not their callers.
  await step('pages', async () => {
    for (const page of ['/', `/thread/${signed.ticket}`, '/api/view?screen=home', `/api/record?repo=${encodeURIComponent(work)}`]) {
      const shown = await fetch(`${base}${page}`, { headers, signal: AbortSignal.timeout(PATIENCE_MS) });
      await shown.arrayBuffer();
      assert.equal(shown.status, 200, page);
    }
  });

  await step('gate1',() => postGate({ kind: KIND_GATE1, title: 'Gate 1', body: 'The design.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices', repo: work, ...design }), 'scripts/pilot-branch.mjs gitUnder');

  takeLive(signed.ticket);
  const gate2 = await step('gate2', () => postGate({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo: work, pr: '#5', sha: at['feat/x'], ticket: signed.ticket }), 'scripts/pilot-branch.mjs gitUnder');

  await step('closing report', () => postGate({ kind: KIND_REPORT, repo: work, ticket: landed.ticket, author: 'pilot:pilot-lander' }), 'scripts/worktrees.mjs git');

  // Origin moves past both signed gate2s, so no landing here gets as far as `pilot land`.
  for (const slug of ['x', 'y']) fs.writeFileSync(path.join(origin, 'refs', 'heads', 'feat', slug), `${at['design/x']}\n`);
  await step('Land again', async () => {
    await tool('deck_reply', { id: refused.gate, text: 'Land again', author: 'pilot:pilot-lander' });
    await settledAt(refused.gate);
  }, list, recreate);

  await step('Sign off', async () => {
    const pressed = await post('/reply', new URLSearchParams({ id: gate2.id, choice: SIGN_OFF }));
    assert.equal(pressed.status, 303);
    await settledAt(gate2.id);
  }, recreate);

  noteRight(right.id, { type: 'ended', line: 'Self-right stopped: the test is over' }); // a running one holds the idle check
  const { ran } = await step('timers', async () => {
    const answered = once(daemon, 'message', { signal: AbortSignal.timeout(PATIENCE_MS) });
    daemon.send('run the timers');
    return (await answered)[0];
  }, list);
  const timers = [...fs.readFileSync(DAEMON, 'utf8').matchAll(/timed\('([\w-]+)'/g)].map(([, name]) => name);
  assert.ok(timers.length >= 6, `the daemon's timers: ${timers}`);
  assert.deepEqual(ran.toSorted(), [...timers, 'idle, awake'].toSorted(), 'each timer ran once');
  mainStayedFree('the whole run');
});

test('the recorder sees a call', async (t) => {
  const dir = tempFolder(t);
  const planted = path.join(dir, 'planted.mjs');
  fs.writeFileSync(planted, [
    "import { execFileSync, spawn } from 'node:child_process';",
    "import { Worker, isMainThread } from 'node:worker_threads';",
    "function plant() {\n  execFileSync(process.execPath, ['--version']);\n}",
    "function start() {\n  spawn(process.execPath, ['--version']);\n}",
    "if (isMainThread && process.argv[2] === 'off') new Worker(new URL(import.meta.url));\nelse {\n  plant();\n  start();\n}\n",
  ].join('\n'));
  const recorded = (where) => {
    const run = path.join(dir, `${where}.jsonl`);
    execFileSync(process.execPath, ['--import', RECORDER, planted, where], { env: { ...process.env, [RECORD_TO]: run }, stdio: 'pipe', windowsHide: true });
    return [recordedOnMain(run), recordedOffMain(run)].map((calls) => calls.map(({ file, fn }) => [path.basename(file), fn]));
  };
  const plant = [['planted.mjs', 'plant'], ['planted.mjs', 'start']];

  assert.deepEqual(recorded('on'), [plant, []]);
  assert.deepEqual(recorded('off'), [[], plant]);
});
