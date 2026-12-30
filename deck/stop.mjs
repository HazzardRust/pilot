/**
 * `pilot stop [--force]` (stop-command spec 1-3, 7, 8, 10, 11; ADR NNNN): closes the pilot sessions left open and idle,
 * then the deck, so `pilot update` goes through. A process is ended by its exact pid only, never by name or tree, and only
 * on two proofs from one fresh process list: its command line, and a start that fits the session on record (L1). `isLive`
 * decides who is open, never who may be ended: it answers live when it cannot tell.
 */

import fs from 'node:fs';
import path from 'node:path';

import { sameRepo } from './items.mjs';
import { processOwner } from './lander.mjs';
import { isRunning, liveRuns } from './liveness.mjs';
import { oneLine } from './one-line.mjs';
import { isClaude, isDeckClient, lineage, processTable, stopDeckProcess } from './procs.mjs';
import { eventsOf, rightsOf } from './rights.mjs';
import { sessionPid } from './run-claim.mjs';
import { runState } from './run-state.mjs';
import { runName } from './runs.mjs';
import { storeDir } from './store-dir.mjs';
import { IN_FLIGHT } from './store-gone.mjs';
import { storePid } from './store-restore.mjs';
import { coPilotFor } from './store-runs.mjs';
import { deckSnapshot } from './store-snapshot.mjs';

const USAGE = `usage: pilot stop [--force]
Closes each open, idle pilot session, then the deck, so that pilot update can go through.
Left alone: a session with a landing, an agent or a co-pilot at work, the session you run it in, and the
deck while a session is open, a landing is in flight or an agent it started is up.
--force closes a working session too; it never cuts a landing or an agent the deck started.
A closed session's conversation can be resumed with claude --resume.
`;

/** How far after a session's `startedAt` its client may seem to have started (A7), as in `liveness.mjs`. */
const START_SLACK_MS = 60_000;
/** Ages in the process list are whole seconds: two of them compared may be this far out (A7). */
const AGE_SLACK_S = 2;
/** How long an ended process has to go (L2). */
const GONE_MS = 10_000;
const POLL_MS = 100;

const listOf = (value) => (Array.isArray(value) ? value : []);
const hasStart = (row) => row?.ageS > 0; // procs reads a start it cannot see as age 0

/** The live runs, each named `<folder>` or `<folder> (<feature>)`; `seams` are `isLive`'s. */
export function openSessions(seams) {
  return liveRuns(listOf(deckSnapshot().runs), seams).map((run) => {
    const folder = oneLine(runName(run.repo));
    return { run, name: run.feature ? `${folder} (${oneLine(run.feature)})` : folder };
  });
}

/** The deck serving this store: null when none does, undefined when that cannot be told. `storePid` may answer the configured port's deck, which can be another store's. */
async function ownDeckPid() {
  try {
    const pid = await storePid();
    if (!Number.isInteger(pid)) return pid;
    return fs.readFileSync(path.join(storeDir(), 'deck.pid'), 'utf8').startsWith(`${pid} `) ? pid : undefined;
  } catch {
    return undefined;
  }
}

const landingOf = (deck, repo) => listOf(deck.items).find((item) => IN_FLIGHT.has(item?.landing?.state) && (repo === undefined || sameRepo(item.repo, repo)));

/** The sign of work in `repo`, or null. An agent from before `since`, the window's start, died with an earlier window; with no `since`, or no start of its own, it counts. */
function workIn(deck, repo, since) {
  const landing = landingOf(deck, repo);
  if (landing) return `a landing is ${landing.landing.state}`;
  const agent = listOf(deck.records)
    .filter((entry) => sameRepo(entry?.repo, repo))
    .flatMap(({ record }) => runState(record).agents)
    .find(({ live, start }) => live && !(Date.parse(start) < since));
  if (agent) return `an agent is still working (${oneLine(agent.agent)})`;
  const coPilot = coPilotFor(repo, deck);
  return coPilot?.live ? `a co-pilot is working on ${oneLine(coPilot.ticket)}` : null;
}

const startFits = (run, row, at) => hasStart(row) && at - row.ageS * 1000 <= Date.parse(run.startedAt) + START_SLACK_MS;

/** What to do with one open session, from the list read at `at`: `{ end: pid }`, or `{ why }` it is left, `working` when `--force` would close it. */
function judge(run, { table, at, own, deck, force }) {
  const row = (pid) => table.find((p) => p.pid === pid);
  const client = row(run.pid);
  const parent = client && row(client.ppid);
  if (own.has(run.pid) || own.has(client?.ppid)) return { why: 'this command runs inside it; close it by hand' };
  if (!client || !isDeckClient(client) || !startFits(run, client, at)) return { why: `process ${run.pid} could not be shown to be this session; close it by hand` };
  // A dead parent's number can be another program's by now: one that started after the client is not its window. Off
  // Windows init (pid 1) takes an orphan in; under another reaper the client is left, its window not recognised.
  const windowGone = !parent || (client.ppid === 1 && !isClaude(parent)) || (hasStart(parent) && parent.ageS + AGE_SLACK_S < client.ageS);
  const since = !windowGone && hasStart(parent) ? at - (parent.ageS + AGE_SLACK_S) * 1000 : undefined;
  const work = force ? null : workIn(deck, run.repo, since);
  if (work) return { why: work, working: true };
  if (windowGone) return { end: client.pid };
  if (!isClaude(parent) || !hasStart(parent)) return { why: 'its window is not one pilot recognises; close it by hand' };
  return { end: parent.pid };
}

/** An agent this store's deck started that is still up, as its pid. Never `liveAgent`, which can end one. */
function deckAgent(deckPid, { table, at, deck, alive }) {
  const child = table.find((p) => p.ppid === deckPid && isClaude(p));
  if (child) return child.pid;
  const landers = Object.values(deck.landers ?? {});
  const rights = rightsOf().map(({ id }) => eventsOf(id).findLast(({ type }) => type === 'started')).filter(Boolean).map(({ pid, at: startedAt }) => ({ pid, startedAt }));
  return [...landers, ...rights].find((record) => Number.isInteger(record?.pid) && processOwner(record, { alive, table: () => table, now: at, heard: new Set() }) !== 'gone')?.pid;
}

/** Ends pids and waits for them; a kill that fails is told by the pid still being up. */
function ender({ kill, alive, now, pause }) {
  return {
    end(pid) {
      try {
        kill(pid);
      } catch {
        // Gone already, or refused: whether it is still up is what is asked next.
      }
    },
    async gone(up, ms = GONE_MS) {
      for (const until = now() + ms; up() && now() < until; ) await pause(POLL_MS);
      return !up();
    },
    alive,
  };
}

/** The deck, last (L3): its line and whether the process list failed, or nothing when none serves this store. */
async function stopDeck({ open, deckPid, read, kill, alive, now, processes }) {
  const pid = await deckPid();
  if (pid === null) return {};
  if (open) return { line: 'left the deck: a session is still open' };
  if (pid === undefined) return { line: 'left the deck: could not tell which process runs it' };
  const deck = deckSnapshot();
  const landing = landingOf(deck);
  if (landing) return { line: `left the deck: a landing is ${landing.landing.state}` };
  const at = now();
  let table;
  try {
    table = read();
  } catch {
    return { line: 'left the deck: could not read the process list', unread: true };
  }
  const agent = deckAgent(pid, { table, at, deck, alive });
  if (agent) return { line: `left the deck: an agent it started is still running (process ${agent})` };
  try {
    stopDeckProcess(pid, { read: () => table, kill });
  } catch (err) {
    if (alive(pid)) return { line: `could not stop the deck: ${oneLine(err.message)}` };
  }
  return { line: (await processes.gone(() => alive(pid))) ? 'stopped the deck' : `could not stop the deck: process ${pid} is still running` };
}

/** `pilot stop`: one line per thing closed or left, and 0 when no open session blocks an update, 1 when one does or the process list could not be read. */
export async function stop({ force = false } = {}, deps = {}) {
  const {
    read = processTable, kill = (pid) => process.kill(pid), alive = isRunning, self = process.pid, now = Date.now,
    pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), deckPid = ownDeckPid, env = process.env,
  } = deps;
  const processes = ender({ kill, alive, now, pause });
  // Dated before the read, so a start reads early if anything, which favours an agent.
  const at = now();
  let table;
  try {
    table = read();
  } catch (err) {
    return { lines: [`could not read the process list, so nothing was stopped: ${oneLine(err.message, 200)}`], code: 1 };
  }
  // A tool's shell can break the chain of parents (Git Bash), so the session's own pid is asked of the environment too.
  const own = new Set([...lineage(table, self), ...lineage(table, sessionPid(env, self))]);
  const deck = deckSnapshot();
  const sessions = openSessions({ table: () => table, alive, now: at, verdicts: new Map() })
    .map(({ run, name }) => ({ run, name, ...judge(run, { table, at, own, deck, force }) }));

  const ending = sessions.filter((session) => session.end !== undefined);
  for (const pid of new Set(ending.map((session) => session.end))) processes.end(pid);
  const isUp = ({ run, end }) => alive(end) || alive(run.pid);
  if (!(await processes.gone(() => ending.some(isUp)))) {
    // The window went and its client did not: the client itself, on the same proof read again (L2).
    const alone = ending.filter(({ run, end }) => !alive(end) && alive(run.pid));
    try {
      const again = now();
      const rows = alone.length ? read() : [];
      for (const { run } of alone) {
        const row = rows.find((p) => p.pid === run.pid);
        if (row && isDeckClient(row) && startFits(run, row, again)) processes.end(run.pid);
      }
      await processes.gone(() => alone.some(isUp), alone.length ? AGE_SLACK_S * 1000 : 0);
    } catch {
      // The list cannot be read now: the client stays up, and its line says so.
    }
  }

  const lines = sessions.map((session) => {
    if (session.why) return `left ${session.name}: ${session.why}`;
    return isUp(session) ? `could not close ${session.name}: it is still running; close it by hand` : `closed ${session.name}`;
  });
  const open = sessions.some((session) => session.why || isUp(session));
  const { line, unread } = await stopDeck({ open, deckPid, read, kill, alive, now, processes });
  if (line) lines.push(line);
  if (sessions.some(({ working }) => working)) lines.push('Wait for that work to end, or close its session anyway with `pilot stop --force`.');
  return { lines: lines.length ? lines : ['Nothing to stop. Run `pilot update` now.'], code: open || unread ? 1 : 0 };
}

/** The command: `--help` is the usage and exit 0, any other argument the usage and exit 2; neither stops anything. */
export async function main(args = [], deps = {}) {
  const { stdout = (text) => process.stdout.write(text), stderr = (text) => process.stderr.write(text) } = deps;
  if (args.length === 1 && args[0] === '--help') {
    stdout(USAGE);
    return 0;
  }
  if (args.length > 1 || (args.length === 1 && args[0] !== '--force')) {
    stderr(USAGE);
    return 2;
  }
  const { lines, code } = await stop({ force: args[0] === '--force' }, deps);
  stdout(`${lines.join('\n')}\n`);
  return code;
}
