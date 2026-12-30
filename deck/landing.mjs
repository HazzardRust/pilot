/**
 * A signed gate2 lands the feature (gate2-lands spec 1, 4, 5, 8; L1-L4, L9, L10; ADR 0111). The
 * third process the daemon starts, after the browser opener and Start's window (ADR 0050): on a
 * Sign off press of a gate2, `node <bin/pilot.mjs> land` in the ticket's run-record worktree.
 *
 * The shape is fixed. No shell, and nothing from the request or the store reaches argv: the
 * worktree reaches the child as `cwd` alone, after it is checked to be an absolute directory and
 * a checkout of the gate2's own repository. `land()` is never called in this process, because its
 * `spawnSync` would freeze every page for the length of the suite; the daemon waits on the child
 * asynchronously instead. Every outcome is a line on the gate2's thread, written by the store.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { EVENT } from '../hooks/lib/deck-events.js';
import { isWindows } from '../hooks/lib/platform.js';
import { closeLanded } from './closing-report.mjs';
import { KIND_GATE2, KIND_TICKET, isOpen, stateOf } from './items.mjs';
import { ensureLander } from './lander.mjs';
import { clockOf, holdLanding, landChildOf, landDir, pidAlive, postSteps, readClock } from './land-child.mjs';
import { offMain } from './off-main.mjs';
import { processTable } from './procs.mjs';
import { startProgram } from './starter.mjs';
import { held } from './hold-log.mjs';
import { writeTurn } from './write-line.mjs';
import { driftLine, neverGranted, planDrift } from './recut.mjs';
import { repoOf, sameRepo } from './runs.mjs';
import { lastTouch, touchClock } from '../scripts/limited-run.mjs';
import { sessionEnv } from './session.mjs';
import { DeckRefusal, beginLanding, deckSnapshot, findCredential, interruptLandings, noteLanding, recordForTicket, settleLanding } from './store.mjs';
import { readDeck } from './store-core.mjs';
import { noteDeck, queueLanding } from './store-items.mjs';

const PILOT_BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pilot.mjs');

/** The most of land's output a thread keeps: its last this many characters (L9). */
const MAX_LANDING_CHARS = 2000;

/** How long land may go with no test running and no wait for a turn before its tree is killed (A3; landing-fixes A10). */
export const LANDING_TIMEOUT_MS = 30 * 60_000;

/** The `land` children this daemon has live: the idle rule never closes the deck under one (process-gc L2). */
let running = 0;

/** How many `land` children this daemon has live. */
export const landingsRunning = () => running;

/** What a press on `gate` waits behind (spec 7, gate2-lands A4): another gate2 in its repository landing. */
const blockerOf = (gate, items) =>
  items.find((item) => item.kind === KIND_GATE2 && item.id !== gate.id && sameRepo(item.repo, gate.repo) && item.landing?.state === 'running');

/** A refusal before anything runs, read on the thread as land's own refusals are. */
const notRun = (why) => new DeckRefusal(`NOT landed: ${why}; nothing run`);

/** How long one git step of a recreate may run, so a dead remote cannot hold the landing for ever. */
const RECREATE_GIT_MS = 60_000;

/** One git step of recreating `worktree`, in `cwd`: an argument array, never a shell, never a prompt; its stdout, or a refusal. */
function gitIn(cwd, args, worktree) {
  try {
    const options = { cwd, encoding: 'utf8', shell: false, timeout: RECREATE_GIT_MS, stdio: ['ignore', 'pipe', 'pipe'] };
    return execFileSync('git', args, { ...options, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true }).trim();
  } catch (err) {
    const said = String(err.stderr ?? '').trim().split('\n').at(-1) || err.code || err.message;
    throw notRun(`the worktree ${worktree} is gone and git ${args[0]} could not recreate it (${findCredential(said) ? 'its output was withheld' : said})`);
  }
}

/**
 * A gone worktree added again at its own path from `origin/feat/<slug>` (three-lanes spec 16), and
 * only when that tip is the gate2's `sha`: the worktree is checked out at the tip it was checked
 * against, never at whatever the branch moved to since. Synchronous git, up to a minute a step: a job for `offMain`.
 */
export function recreate(gate, slug, worktree) {
  const gone = `the worktree ${worktree} is gone and`;
  if (typeof slug !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug)) throw notRun(`${gone} its run record names no slug to recreate it from`);
  if (typeof gate.sha !== 'string' || !/^[0-9a-f]{7,40}$/i.test(gate.sha)) throw notRun(`${gone} the gate2 names no sha to recreate it at`);
  const repo = repoOf(gate.repo);
  if (repo === null) throw notRun(`${gone} ${gate.repo} is not a checkout to recreate it from`);
  const branch = `feat/${slug}`;
  const git = (...args) => gitIn(repo, args, worktree);
  git('fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
  const tip = git('rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}^{commit}`);
  if (!tip.toLowerCase().startsWith(gate.sha.toLowerCase())) throw notRun(`origin/${branch} is at ${tip.slice(0, 7)}, the gate2 signed ${gate.sha}`);
  // `-B` would reset a local branch past the tip, leaving its commits to the reflog alone.
  const local = git('for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`);
  const ahead = local ? Number(git('rev-list', '--count', `${tip}..${local}`)) : 0;
  if (ahead > 0) throw notRun(`the local ${branch} holds ${ahead} commits origin/${branch} does not, at ${local.slice(0, 7)}`);
  // The deleted directory is still registered, and holds the branch, until it is pruned.
  git('worktree', 'prune');
  git('worktree', 'add', '--quiet', '-B', branch, worktree, tip);
}

/** The record's worktree, checked at press time (L3), or a refusal naming what is wrong. `gone` is `recreate`'s to add back, under `slug`; nothing is added here. */
export function worktreeFor(gate, deck = deckSnapshot()) {
  let record;
  try {
    ({ record } = recordForTicket(gate.repo, gate.ticket, deck));
  } catch (err) {
    if (err instanceof DeckRefusal) throw notRun(err.message);
    throw err;
  }
  if (!record) throw notRun(`no run record names ticket ${gate.ticket}`);
  const { worktree } = record;
  if (typeof worktree !== 'string' || worktree === '') throw notRun(`the run record for ticket ${gate.ticket} names no worktree`);
  if (!path.isAbsolute(worktree)) throw notRun(`the worktree ${worktree} is not an absolute path`);
  let stat;
  try {
    stat = fs.statSync(worktree);
  } catch (err) {
    if (err.code === 'ENOENT') return { worktree, slug: record.slug, gone: true };
    if (err.code === 'ENOTDIR') throw notRun(`the worktree ${worktree} is gone`);
    throw notRun(`the worktree ${worktree} could not be checked (${err.code})`);
  }
  if (!stat.isDirectory()) throw notRun(`the worktree ${worktree} is not a directory`);
  const repo = repoOf(gate.repo) ?? gate.repo;
  if (!sameRepo(repoOf(worktree), repo)) throw notRun(`${worktree} is not a checkout of ${repo}`);
  return { worktree, gone: false };
}

/** What the thread says land said: stdout, stderr only when stdout is empty, its tail, and never a credential (L9). */
function landingLine(code, stdout, stderr) {
  const held = stdout.trim() || stderr.trim();
  const exited = code === null ? 'was killed' : code === undefined ? 'exited under the last deck' : `exited ${code}`;
  if (held === '') return `${code === 0 ? 'landed' : 'NOT landed'}: pilot land ${exited} and printed nothing`;
  // Read over all that is held, not the tail alone, so a secret cut in half at the tail's edge is still found.
  const credential = findCredential(held);
  if (credential) return `${code === 0 ? 'landed' : 'NOT landed'}: pilot land ${exited} and its output was withheld: it looks like ${credential}`;
  return held.slice(-MAX_LANDING_CHARS);
}

/** `landed <branch> on <pilot> at <sha7>`: the SHA land printed, or undefined. */
const shaOf = (line) => /^landed \S+ on \S+ at ([0-9a-f]{7,40})\b/m.exec(line)?.[1];

const logFailure = (err) => console.error('[deck] a landing step failed:', err?.message ?? err);

/**
 * Run `step`, logging what it throws: after the press is answered the daemon has nobody else
 * to tell, and a throw in a child's event handler would take the daemon down.
 */
const logged = (step) => {
  try {
    step();
  } catch (err) {
    logFailure(err);
  }
};

/**
 * Stop a child of the deck and everything it started, off main (deck-never-blocks L1): the seam's `killTree`, by the
 * process group off Windows, where each child is spawned detached to lead one. The pid is a held child's (L6), or an
 * adopted land's just proved its own. Rejects when the tree could not be stopped.
 */
export const stopTree = (pid) => offMain('../hooks/lib/platform.js', 'killTree', pid, { group: true });

/**
 * The options `pilot land` is spawned with: no shell, no window, stdin ignored, its own process
 * group off Windows, and the daemon's environment less the parent session's markers. The parity
 * test spawns the suite through these, so it runs the tests the way a landing does (spec 6).
 */
export function landingSpawnOptions(cwd, env, platform) {
  return {
    cwd,
    shell: false,
    windowsHide: true,
    detached: !isWindows(platform),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: sessionEnv(env),
  };
}

/** How often a landing is looked at: an adopted one's pid, and any one's clock file for a step to post (landing-fixes spec 13). */
const LOOK_MS = 2_000;

/** Posts the steps of `gate2Id`'s landing, the pages repainted when there was one. */
function tellSteps(gate2Id, announce, lines) {
  let posted = false;
  logged(() => {
    posted = held('landing:steps', () => postSteps(gate2Id, lines));
    if (posted) announce?.('landing-step');
  });
  return posted;
}

/**
 * The looks at one landing's clock, `told` of its lines already on the thread. `look` reads it off main, where that read
 * can stall for seconds under load, and the store only when a line was added; lines that were not posted are tried again.
 * `end` posts the rest in place, so they stand above the end line, and a look still out then posts nothing.
 */
function looksAt(gate2Id, announce, told = 0) {
  let ended = false;
  return {
    look: async () => {
      const lines = await readClock(gate2Id);
      if (!ended && lines.length > told && tellSteps(gate2Id, announce, lines)) told = lines.length;
    },
    end: () => {
      ended = true;
      tellSteps(gate2Id); // the end's own notice repaints
    },
  };
}

/** What is left of `limitMs` since `beat`, a clock's last touch: 0 when it has passed, or with no clock. */
const leftOf = (beat, limitMs, now) => (beat === undefined ? 0 : Math.max(0, beat + limitMs - now));

/** Only the tail is ever shown, so only a bounded tail is ever held. */
const keep = (held, chunk) => (held + chunk).slice(-4 * MAX_LANDING_CHARS);

/** What a child wrote to its land dir (never-stuck spec 21): `out` and `err`, each its tail, empty when unreadable. */
function outputIn(dir) {
  // Only the tail's bytes are read, so a land that printed without end cannot fill this daemon.
  const tail = (name) => {
    let fd;
    try {
      fd = fs.openSync(path.join(dir, name), 'r');
      const { size } = fs.fstatSync(fd);
      const length = Math.min(size, 16 * MAX_LANDING_CHARS);
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, size - length);
      return keep('', buffer.toString('utf8'));
    } catch {
      return '';
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  };
  return { stdout: tail('out'), stderr: tail('err') };
}

/**
 * Watch a spawned child to its one settle: `done({ code, stdout, stderr })` on close, `done({ error })`
 * when it cannot run, `done({ timedOut: true })` past `timeoutMs`, once its tree's stop has finished (deck-never-blocks
 * L13). `lastBeat`, given, answers when the child's clock was last touched: the limit counts from then, and from the start
 * when it answers undefined (landing-fixes L9). Counted in `running` while live, so the idle rule never closes the deck under it; a pipeless child's `dir` is
 * read on close.
 */
export function watch(child, { clock, kill, timeoutMs, done, dir, lastBeat }) {
  let stdout = '';
  let stderr = '';
  const piped = child.stdout != null;
  for (const stream of piped ? [child.stdout, child.stderr] : []) {
    stream.setEncoding('utf8');
    stream.on('error', (err) => console.error('[deck] a landing stream failed:', err.message));
  }
  child.stdout?.on('data', (chunk) => (stdout = keep(stdout, chunk)));
  child.stderr?.on('data', (chunk) => (stderr = keep(stderr, chunk)));
  // `error` and `close` can both arrive for one child; the first settles, once, unless its stop is out: that one's end settles.
  let settled = false;
  let stopping = false;
  let timer;
  const settle = (outcome) => {
    if (settled || stopping) return;
    settled = true;
    running -= 1;
    clock.clearTimeout(timer);
    logged(() => held('landing:settle', () => done(outcome)));
  };
  // Counted only once every settle path is attached, so each child counted is uncounted exactly once.
  running += 1;
  child.on('error', (error) => settle({ error }));
  child.on('close', (code) => settle({ code, ...(piped ? { stdout, stderr } : outputIn(dir)) }));
  // Settled on the stop's end, not on the killed child's close, so a kill that fails still frees it.
  const late = () => {
    const left = leftOf(lastBeat?.(), timeoutMs, Date.now());
    if (left > 0) return arm(left);
    let stop;
    logged(() => (stop = kill(child)));
    if (!(stop instanceof Promise)) return settle({ timedOut: true });
    stopping = true;
    void stop.catch(logFailure).then(() => {
      stopping = false;
      settle({ timedOut: true });
    });
  };
  const arm = (ms) => {
    timer = clock.setTimeout(late, ms);
    timer?.unref?.();
  };
  arm(timeoutMs);
}

// Every outcome is a line on the gate2's thread and the note on the ticket's feature row (clean-landing spec 12).
// A recreated worktree opens every line after it (three-lanes spec 16).
function writerFor(gate, deps, opened = '') {
  const { announce = () => {} } = deps;
  return (outcome) => {
    const said = { ...outcome, line: opened + outcome.line };
    let stored = false;
    // One read and one write for the thread, the row and the close (deck-never-blocks S14); a note or a close that throws
    // is logged and the settle is still stored.
    logged(() => {
      const held = readDeck();
      const within = (deck) => {
        logged(() => noteLanding(gate.repo, gate.ticket, said, deck));
        // A landed feature's gate2 is resolved, no session present (gate2-frees-lane spec 4, L3); the closing report
        // is the lander's (lander S15), its first human step land's main PR (one-integration-line spec 3).
        if (said.ok) logged(() => closeLanded(gate.id, deck));
      };
      settleLanding(gate.id, said, { within, held });
      stored = true;
    });
    // Land's raw output is on the thread, withheld where it holds a credential, and never left on disk (never-stuck spec 21).
    logged(() => fs.rmSync(landDir(gate.id), { recursive: true, force: true }));
    // A stored settle frees the repository: the oldest press queued there starts (spec 7). One that could not be stored
    // frees nothing, and a queued landing refused so would be tried again on every pass of the loop (deck-never-blocks Q5).
    if (stored) void startQueuedSoon(deps);
    // The codebase moved: every unbuilt plan it touched goes back to planning (never-stuck spec 14), after the landed line, never awaited.
    if (said.ok) void driftAfterLanding(gate.id, deps).then((ids) => ids.length > 0 && logged(() => announce('landing-drift')));
    // A refusal is the lander's to retry or resolve: the deck starts one if none is live (standing-lander spec 1).
    if (!said.ok) ensureLander(gate.repo);
  };
}

/**
 * A settle's `startQueued`, in a pass of the loop of its own (deck-never-blocks S17). Counted in `running` meanwhile, so the
 * deck never closes in the gap; one that dies there leaves the landing queued for the next start. Announced, since the
 * settle's own notice is out by then. Never rejects, since nobody awaits it.
 */
async function startQueuedSoon(deps) {
  running += 1;
  try {
    await writeTurn();
    if (held('landing:queued', () => startQueued(deps)) > 0) deps.announce?.('landing-queued');
  } catch (err) {
    logFailure(err);
  } finally {
    running -= 1;
  }
}

/**
 * Land the feature a gate2 signs. Never throws: a refusal, a spawn that fails and land's exit
 * are each a line on the gate2's thread, and a land with no test running for LANDING_TIMEOUT_MS is killed and says so
 * (A3). A gone worktree is recreated off main after this returns, the landing already stored running, so a second press
 * in the repository queues behind it (deck-never-blocks L12). `spawn`, `env`, `clock`, `kill` and `recreate` are seams
 * for the tests; `announce` repaints the pages once it settles.
 */
export function startLanding(gate2Id, deps = {}) {
  const { env = process.env } = deps;
  try {
    // One read for the checks and the write that stores the landing (deck-never-blocks S13).
    const held = readDeck();
    const gate = held.items.find((item) => item.id === gate2Id);
    if (gate?.kind !== KIND_GATE2) return;
    const write = writerFor(gate, deps);
    // Any value at all: the one reason to set it is to stop a push (L10).
    if (env.PILOT_DECK_NO_LAND) return write({ ok: false, line: 'landing is turned off on this deck' });
    // One land per repository at a time (A4): a press while another runs there is queued, once, and spawns nothing.
    const behind = blockerOf(gate, held.items);
    if (behind) return gate.landing?.state === 'queued' ? undefined : void queueLanding(gate2Id, behind.id, held);
    let found;
    try {
      found = worktreeFor(gate, held);
    } catch (err) {
      if (!(err instanceof DeckRefusal)) throw err;
      return write({ ok: false, line: err.message });
    }
    const { worktree } = found;
    // Running is stored before anything runs, the feature row's note in the same write: a write that fails throws to
    // the catch below with nothing spawned; a note that throws is only logged.
    const within = (deck) => logged(() => noteLanding(gate.repo, gate.ticket, { ok: null, line: `landing started in ${worktree}` }, deck));
    const { startedAt } = beginLanding(gate2Id, { worktree, within, held }).landing;
    if (found.gone) void landRecreated(gate, found, startedAt, deps);
    else spawnLand(gate, worktree, write, deps, held);
  } catch (err) {
    console.error('[deck] a landing could not start:', err.message);
  }
}

/**
 * The rest of `startLanding` for a gone worktree: recreate it off main, then land. Counted in `running` meanwhile, so the
 * idle rule never closes the deck under it. The landing is read again after the wait: one settled or begun again since is
 * not this call's to start or to refuse. Never rejects, since nobody awaits it.
 */
async function landRecreated(gate, { worktree, slug }, startedAt, deps) {
  const { recreate: add = (...args) => offMain('./landing.mjs', 'recreate', ...args), announce = () => {} } = deps;
  running += 1;
  try {
    // Plain fields: `gate` is a draft, which no worker can be sent (deck-in-memory L3).
    const refusal = await add({ id: gate.id, repo: gate.repo, sha: gate.sha }, slug, worktree).then(() => null, (err) =>
      err instanceof DeckRefusal ? err : notRun(`the worktree ${worktree} is gone and could not be recreated (${err?.message ?? err})`));
    await writeTurn(); // two recreates that end together do not add up to one hold (deck-never-blocks S17)
    const landing = deckSnapshot().items.find((item) => item.id === gate.id)?.landing;
    if (landing?.state !== 'running' || landing.startedAt !== startedAt || landing.pid !== undefined) return;
    if (refusal === null) return spawnLand(gate, worktree, writerFor(gate, deps, `recreated ${worktree} at ${gate.sha.slice(0, 7)}; `), deps);
    writerFor(gate, deps)({ ok: false, line: refusal.message });
    logged(() => announce('landing-settled'));
  } catch (err) {
    console.error('[deck] a landing could not start:', err?.message ?? err);
  } finally {
    running -= 1;
  }
}

/** What holds a small job's landing to the commit its gate2 measured (small.mjs); any other feature lands its tip. */
function signedArgs(gate, deck) {
  const ticket = deck.items.find((item) => item.id === gate.ticket);
  return ticket && stateOf(ticket) === 'small' ? ['--signed', gate.sha] : [];
}

/** Spawn `pilot land` in `cwd` for a landing stored running, and watch it to its settle through `write`. `held` is the deck that stored it, in the same turn. */
function spawnLand(gate, cwd, write, deps, held) {
  const { spawn = startProgram, env = process.env, announce = () => {}, clock = { setTimeout, clearTimeout, setInterval, clearInterval }, kill = (child) => stopTree(child.pid) } = deps;
  const couldNotStart = (err) => ({ ok: false, line: `NOT landed: pilot land could not start (${err?.message ?? err})` });
  // Land writes to its land dir, not to a pipe of this daemon, so it outlives a restart and its line is still read (never-stuck spec 21).
  // Detached on Windows too, where Node ends any other child with its parent (landing-fixes spec 15); only a landing is adopted, so only it.
  const dir = landDir(gate.id);
  const fds = [];
  let child;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const name of ['out', 'err']) fds.push(fs.openSync(path.join(dir, name), 'w', 0o600));
    // One an earlier landing left holds its steps, which are not this one's, and is no older than this start.
    logged(() => fs.writeFileSync(clockOf(gate.id), '', { mode: 0o600 }));
    touchClock(clockOf(gate.id));
    child = spawn(process.execPath, [PILOT_BIN, 'land', ...signedArgs(gate, held ?? deckSnapshot())], { ...landingSpawnOptions(cwd, { ...env, PILOT_CLOCK: clockOf(gate.id) }), detached: true, stdio: ['ignore', ...fds.splice(0)], windowsHide: true }); // the files are the starter's to close from here
  } catch (err) {
    write(couldNotStart(err));
    return logged(() => announce('landing-settled')); // after a recreate, no request is left to repaint
  } finally {
    for (const fd of fds) fs.closeSync(fd);
  }
  // Its pid on the landing once it has one, so a restarted deck finds it; until then, or when the write fails, the landing reads interrupted there.
  child.once('spawn', () => logged(() => holdLanding(gate.id, child.pid)));
  const steps = looksAt(gate.id, announce);
  const looking = clock.setInterval?.(steps.look, LOOK_MS); // a test's clock may have none
  looking?.unref?.();
  watch(child, {
    clock,
    kill,
    dir,
    timeoutMs: LANDING_TIMEOUT_MS,
    lastBeat: () => lastTouch(clockOf(gate.id)),
    done: ({ code, stdout, stderr, error, timedOut }) => {
      clock.clearInterval?.(looking);
      steps.end();
      if (error) write(couldNotStart(error));
      else if (timedOut) write({ ok: false, line: `NOT landed: stopped after ${LANDING_TIMEOUT_MS / 60_000} min with no test running` });
      else {
        const line = landingLine(code, stdout, stderr);
        const sha = shaOf(line);
        // No code: its end was only seen by its pid, the helper thread that heard it gone, so its line says, as an adopted land's does.
        write({ ok: code === 0 || (code === null && sha !== undefined), sha, line, code });
      }
      logged(() => announce('landing-settled'));
    },
  });
}

/** How long from its start, or its clock's last touch, an adopted land may run before the deck stops it: past a live one's 30, so its own wait ran out first. */
export const ADOPTED_LIMIT_MS = 40 * 60_000;

/**
 * Follow one adopted child, counted in `running`, to one settle of a landing still running on its pid: on its exit, the line
 * in its land dir; past ADOPTED_LIMIT_MS from its start or its clock's last touch, timed out, its tree stopped only while its pid is still the deck's land.
 */
function follow(gate, deps, { table, clock, pollMs, now, stop }) {
  const { pid, startedAt, steps: told } = gate.landing;
  const dir = landDir(gate.id);
  const steps = looksAt(gate.id, deps.announce, told);
  running += 1;
  return new Promise((resolve) => {
    let poll;
    let limit;
    let done = false;
    const finish = (outcome) => {
      if (done) return;
      done = true;
      running -= 1;
      clock.clearInterval(poll);
      clock.clearTimeout(limit);
      steps.end();
      try {
        const current = deckSnapshot().items.find((item) => item.id === gate.id)?.landing;
        if (current?.state === 'running' && current.pid === pid) held('landing:settle', () => writerFor(gate, deps)(outcome));
        if (deps.announce) logged(() => deps.announce('landing-adopted'));
      } catch (err) {
        console.error(`[deck] the adopted landing ${gate.id} could not be settled:`, err?.message ?? err);
      } finally {
        resolve();
      }
    };
    const exited = () => {
      const { stdout, stderr } = outputIn(dir);
      const line = landingLine(undefined, stdout, stderr);
      const sha = shaOf(line);
      finish({ ok: sha !== undefined, sha, line });
    };
    poll = clock.setInterval(() => (pidAlive(pid) ? steps.look() : exited()), pollMs);
    const left = () => leftOf(lastTouch(clockOf(gate.id)), ADOPTED_LIMIT_MS, now());
    const late = async () => {
      if (left() > 0) return void (limit = clock.setTimeout(late, left()));
      let stopped;
      try {
        const askedAt = now();
        const rows = await table();
        if (done) return; // it ended while the list was read, and its own line is written
        // A pid no longer the land's is one reused after it exited: its line is in its land dir, and nothing is stopped.
        if (!landChildOf(gate.landing, { table: () => rows, now: askedAt })) return exited();
        clock.clearInterval(poll); // its exit under the stop settles nothing (deck-never-blocks L13)
        await stop(pid);
        stopped = `the deck stopped land ${pid}`;
      } catch (err) {
        stopped = `land ${pid} could not be stopped (${err?.message ?? err})`;
      }
      finish({ ok: false, line: `NOT landed: timed out after ${ADOPTED_LIMIT_MS / 60_000} min; ${stopped}` });
    };
    limit = clock.setTimeout(late, Math.max(left(), Date.parse(startedAt) + ADOPTED_LIMIT_MS - now()));
  });
}

/**
 * The daemon's re-adoption at start (never-stuck spec 21): each running landing whose pid is still the deck's land child
 * (`landChildOf`) is followed to its exit; every other reads interrupted, its process left as it is (ADR 0035), and so does
 * every one when the process table cannot be read. `table` may answer a promise, as the daemon's does; a landing begun
 * while it is out is never touched, and the queued ones start after the sweep (deck-never-blocks L8). The daemon's `turn`
 * is waited for before each of its two writes; without one they are made in place. Resolves once every
 * adopted child has settled; never rejects.
 */
export async function adoptLandings(deps = {}) {
  const { table = processTable, clock = { setInterval, clearInterval, setTimeout, clearTimeout }, pollMs = LOOK_MS, now = Date.now, stop = stopTree, turn, announce = () => {} } = deps;
  let stored = [];
  let adopted = [];
  try {
    stored = deckSnapshot().items.filter((item) => item.kind === KIND_GATE2 && item.landing?.state === 'running');
    const live = stored.filter((item) => pidAlive(item.landing.pid));
    if (live.length > 0) {
      const askedAt = now();
      let rows = table();
      if (rows instanceof Promise) rows = await rows; // rows given in place are swept in place
      adopted = live.filter((item) => landChildOf(item.landing, { table: () => rows, now: askedAt }));
    }
  } catch (err) {
    console.error('[deck] the land children a restart left could not be read; their landings read interrupted:', err?.message ?? err);
  }
  const lost = new Set(stored.filter((item) => !adopted.includes(item)).map((item) => item.id));
  try {
    if (lost.size > 0) {
      if (turn) await turn('landings');
      interruptLandings((item) => !lost.has(item.id));
      announce('landing-interrupted');
    }
  } catch (err) {
    console.error('[deck] the landings a restart interrupted could not be settled:', err?.message ?? err);
  }
  const settled = adopted.map((gate) => follow(gate, deps, { table, clock, pollMs, now, stop }));
  // A press the last daemon queued starts (gate2-frees-lane spec 7), now that the landing it waits behind is judged.
  try {
    if (turn) await turn('queued');
    startQueued(deps);
  } catch (err) {
    console.error('[deck] the landings a restart left queued could not start:', err.message);
  }
  await Promise.all(settled);
}

/** A drift line without its `(<why>)`: what two lines on one thread are compared by. */
const withoutWhy = (line) => line.replace(/^Drift \([^)]*\): /, '');

/**
 * The post-landing sweep (never-stuck spec 14; recut-decision spec 2): each open, signed, never-granted yellow ticket
 * of a landed gate2's repository is checked with `planDrift`, one at a time. A drifted one is only noted: its own
 * thread gets one `driftLine`, the gate2 one line naming them all, and its state and plan stay, since a re-cut is the
 * pilot's or co-pilot's decision. An unchecked drift moves nothing (L10), and a ticket granted while its check ran is
 * left. Resolves the ids noted; never rejects, since nobody awaits it.
 */
export async function driftAfterLanding(gate2Id, deps = {}) {
  const { planDrift: check = planDrift } = deps;
  const noted = [];
  const named = [];
  try {
    const items = deckSnapshot().items;
    const gate = items.find((item) => item.id === gate2Id && item.kind === KIND_GATE2);
    if (gate?.landing?.state !== 'landed') return [];
    const why = `landing ${String(gate.landing.sha ?? 'unknown').slice(0, 7)}`;
    const queued = items.filter((item) => item.kind === KIND_TICKET && item.id !== gate.ticket && typeof item.repo === 'string' &&
      sameRepo(item.repo, gate.repo) && isOpen(item) && stateOf(item) === 'yellow' && neverGranted(item));
    for (const { id, repo, plan } of queued) {
      try {
        const drift = await check(repo, plan);
        if (drift.state !== 'moved' && drift.state !== 'gone') continue;
        // Read again after the await: a grant in the meantime stamped the plan, and a granted plan is never noted (L4).
        const now = deckSnapshot().items.find((item) => item.id === id);
        if (!neverGranted(now) || !isOpen(now) || stateOf(now) !== 'yellow') continue;
        // planDrift is cumulative, so a drift already noted reads the same at every later landing: one line per drift
        // (spec 2). A replan or a gate1 re-sign since moved the plan, so the same text after either is a new drift.
        const line = driftLine(drift, why);
        const signedAt = deckSnapshot().items.find((item) => item.id === now.plan.gate1)?.resolvedAt ?? '';
        const last = now.replies?.findLast((reply) => reply.author === 'deck' && /^(Drift \(|Replanned at )/.test(reply.text ?? '') && String(reply.repliedAt) > signedAt)?.text;
        if (last?.startsWith('Drift (') && withoutWhy(last) === withoutWhy(line)) continue;
        held('landing:drift', () => noteDeck(id, EVENT.driftKept, line));
        noted.push(id);
        named.push(`${id} (${drift.state === 'gone' ? `plan ${drift.sha.slice(0, 8)} gone` : `${drift.files.length} file${drift.files.length === 1 ? '' : 's'}`})`);
      } catch (err) {
        console.error(`[deck] the landing ${gate2Id} could not note drift on ${id}:`, err?.message ?? err);
      }
    }
    if (named.length > 0) held('landing:drift', () => noteDeck(gate2Id, EVENT.driftAfterLanding, `Drift after this landing: ${named.join('; ')}`));
  } catch (err) {
    console.error(`[deck] the drift sweep after landing ${gate2Id} failed:`, err?.message ?? err);
  }
  return noted;
}

/**
 * Start each queued landing whose repository is free (spec 7): the oldest press first, so a repository's
 * second queued gate2 finds the first running and stays queued. Run after each settle and at the daemon's start. Answers how many were queued.
 */
export function startQueued(deps = {}) {
  const queued = deckSnapshot().items.filter((item) => item.kind === KIND_GATE2 && item.landing?.state === 'queued');
  queued.sort((a, b) => String(a.landing.pressedAt).localeCompare(String(b.landing.pressedAt)));
  for (const { id } of queued) startLanding(id, deps);
  return queued.length;
}

/**
 * The daemon's start-up sweep (lander S15): every ticket's newest gate2 that landed and was left open is
 * resolved. It writes no report: the closing report is the lander's, and there is no orphan fallback (L12).
 * A gate2 that cannot be settled is logged and left. Each takes the daemon's `turn`; without one all are settled in place.
 */
export async function closeLandedAtStart({ turn, announce = () => {} } = {}) {
  const newest = new Map();
  for (const item of deckSnapshot().items) if (item.kind === KIND_GATE2 && item.ticket !== undefined) newest.set(item.ticket, item);
  for (const gate of newest.values()) {
    if (gate.landing?.state !== 'landed') continue;
    try {
      if (turn) await turn('landed');
      if (closeLanded(gate.id)) announce('landing-closed');
    } catch (err) {
      console.error(`[deck] the landed gate2 ${gate.id} could not be settled at start-up:`, err?.message ?? err);
    }
  }
}
