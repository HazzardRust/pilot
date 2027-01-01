#!/usr/bin/env node
/**
 * The deck daemon: one process per machine (L3), serving the page and the JSON API
 * from `deck/server.mjs` over the one store.
 *
 * It is started either by hand (`node bin/pilot.mjs deck`) or, far more often, by the
 * first Claude session that needs it — `deck/client.mjs` spawns this file detached and
 * walks away (A2). Which means this process must assume it has no console, no stdin and
 * nobody reading its stderr: it never prompts, and it never depends on being able to
 * report anything to a human. What it reports failure with instead is the port. A deck
 * that is up answers `/api/health`; a deck that is not, does not.
 *
 * A4 is why a collision is fatal rather than clever. If something already holds the
 * port, this process says so and exits, because the alternative — quietly moving to
 * another port — produces two decks, two URLs and the pile-up the deck exists to end.
 * The session that spawned it then finds a deck answering on the port either way: if
 * the holder is another deck, that is the right answer; if it is not, the session says
 * so rather than serving half a feature.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { atomicWriteFileSync, privateDir } from '../hooks/lib/atomic-write.js';
import { ensureSecret } from '../hooks/lib/deck-secret.js';
import { hostPlatform, isWindows } from '../hooks/lib/platform.js';
import { step } from '../hooks/lib/wrapper-log.js';
import { dropOldEndings, limitHold, limitWaiting } from './agent-ending.mjs';
import { lastHeardAt } from './agents.mjs';
import { holdAwake } from './awake.mjs';
import { healthOf } from './health.mjs';
import { retryExplorers } from './explorer-summons.mjs';
import { writeOpenFile } from './launch.mjs';
import { createDeckHttpServer, DECK_HOST, deckPort, deckUrl } from './server.mjs';
import { held, mark } from './hold-log.mjs';
import { holdIdle } from './idle.mjs';
import { reconcileLanders } from './lander.mjs';
import { adoptLandings, closeLandedAtStart, landingsRunning } from './landing.mjs';
import { dropOldRights, rightsRunning } from './rights.mjs';
import { tickRights } from './self-righter.mjs';
import { announceChange, changes, CHANGED_FOR_BROWSER } from './server-wait.mjs';
import { commandsRunning, loseRuns } from './run-command.mjs';
import { windowsAsks } from './run-rights.mjs';
import { judgeOffMain } from './liveness.mjs';
import { offMain, readTable } from './off-main.mjs';
import { oneLine } from './one-line.mjs';
import { tickReminders } from './reminders.mjs';
import { holdLeash, leashFrom } from './leash.mjs';
import { probeDeck } from './probe.mjs';
import { STALL_AGE_S, noteStall, reapStalled } from './stalled-waits.mjs';
import { archiveOld, listItems, listLiveRuns, postItem, storeDir } from './store.mjs';
import { startBackups } from './backups.mjs';
import { closeStore } from './store-rows.mjs';
import { openOrRecover } from './store-takeover.mjs';
import { noticeExported } from './exported.mjs';
import { defaultsDue } from './store-defaults.mjs';
import { startMemoryLog } from './memory.mjs';
import { startLoopSampler } from './slow-read.mjs';
import { startProgram } from './starter.mjs';
import { startCallLog } from './call-log.mjs';
import { startUsageLog } from './telemetry.mjs';
import { tickServers } from './ticket-servers.mjs';
import { readUsageSwitch } from './usage-switch.mjs';
import { startViews } from './view-pool.mjs';
import { startTurns } from './write-line.mjs';
import { storePid } from './store-restore.mjs';
import { searchPathOnly } from '../scripts/pilot-branch.mjs';
import { SCAN_EVERY_MS, tickScan } from '../scripts/self-right-scan.mjs';

/** How often the archive pass runs after the start's (store-durability A3). */
const ARCHIVE_EVERY_MS = 24 * 60 * 60 * 1000;

/** How often the stalled-wait scan runs (wait-deadlines A4): a stalled wait goes within 55 minutes. */
const STALL_SCAN_MS = 5 * 60 * 1000;
/** How often the landers are reconciled: an unheard exit or a hung lander is acted on within a minute (standing-lander A4). */
const LANDER_RECONCILE_MS = 60 * 1000;

/**
 * The stall age this deck scans with: `PILOT_DECK_STALL_AGE_S` on a leashed deck with its own store only, a scratch
 * deck's live run of the scan (wait-deadlines S3); the user's deck, or any on the real store, waits the full `STALL_AGE_S`.
 */
export function stallAgeOf(env, leashed) {
  const asked = Number(env.PILOT_DECK_STALL_AGE_S);
  const isolated = leashed && Boolean(env.PILOT_DECK_DIR); // its own store holds its own runs, never the real sessions'
  return isolated && Number.isInteger(asked) && asked > 0 && asked < STALL_AGE_S ? asked : STALL_AGE_S;
}

/** Past this the log starts again: these are the last run's diagnostics, not every run's. */
const MAX_LOG_BYTES = 1024 * 1024;

/** How long a crashed deck's shutdown may take before the process is ended anyway (L1). */
const CRASH_EXIT_MS = 2000;

/**
 * Tee this process's stderr into `<storeDir()>/deck.log`.
 *
 * `deck/client.mjs` spawns this file with `stdio: 'ignore'`, which is exactly what lets
 * the daemon outlive the session that started it — and also means every diagnostic it
 * writes goes into a pipe nobody is holding. A deck that cannot say why it refused a
 * request is a deck nobody can debug, so it says it to a file as well. A tee rather than
 * a redirect, because `pilot deck --foreground` runs this with a human watching.
 *
 * Every failure in here is swallowed on purpose. Serving the deck without a log is worse
 * than serving it with one and far better than not serving it at all, so a read-only
 * store directory, or a log another process holds open, must not stop the daemon.
 */
function logToStore() {
  const file = path.join(storeDir(), 'deck.log');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.statSync(file, { throwIfNoEntry: false })?.size > MAX_LOG_BYTES) {
      fs.truncateSync(file, 0);
    }
    const log = fs.openSync(file, 'a');
    const toStderr = process.stderr.write.bind(process.stderr);
    process.stderr.write = (chunk, ...rest) => {
      try {
        // The encoding is `write`'s optional second argument, and honouring it is what
        // keeps the file byte-for-byte what stderr got. Nothing in the deck writes
        // anything but utf8 strings today; a log that quietly re-encodes them would be
        // a worse bug to find later than these two lines are to write now.
        const encoding = typeof rest[0] === 'string' ? rest[0] : 'utf8';
        fs.writeSync(log, typeof chunk === 'string' ? Buffer.from(chunk, encoding) : Buffer.from(chunk));
      } catch {
        /* a log that cannot be written must never take the deck down with it */
      }
      return toStderr(chunk, ...rest);
    };
  } catch {
    /* likewise */
  }
  return file;
}

/** Binds the deck, or rejects with the reason it could not. `exit` is what `POST /api/exit` runs (L3). */
export function startDaemon({ port = deckPort(), host = DECK_HOST, exit } = {}) {
  return new Promise((resolve, reject) => {
    const server = createDeckHttpServer({ exit });
    const failed = (err) => reject(err);
    server.once('error', failed);
    server.listen(port, host, () => {
      server.off('error', failed);
      resolve(server);
    });
  });
}

/** What keeps the deck up though no request comes: the landings, the commands the user started, and the running self-rights, which wait on CI with no agent. */
const workRunning = () => landingsRunning() + rightsRunning() + commandsRunning();

/** What the idle rule counts: that, and a usage limit's wait, whose next try only an open deck makes. The computer may sleep through it. */
const idleHolders = () => workRunning() + (limitWaiting() ? 1 : 0);

/**
 * The user's deck's idle rule (L2): every request stamps the clock, and `onIdle` runs once 10
 * minutes pass with no request, no landing, no wait for the usage limit and no `claude` process. Returns stop().
 */
export function holdUsersDeckIdle(server, onIdle, { now = Date.now, table = readTable, landings = idleHolders, intervalMs } = {}) {
  let lastRequestAt = now();
  server.on('request', () => {
    lastRequestAt = now();
  });
  return holdIdle({ lastRequestAt: () => lastRequestAt, landings, table, onIdle, now, intervalMs });
}

/** A look, after each tick that may start or outlast a usage limit's wait, that repaints the pages when its line changed. Never throws. */
function waitTeller(announce) {
  let told;
  return () => {
    try {
      const at = limitHold()?.retryAt;
      if (at === told) return;
      told = at;
      announce('usage-limit');
    } catch (err) {
      console.error('[deck] the usage limit wait could not be read:', err.message);
    }
  };
}

/** What the keep-awake rule reads (stay-awake L3): the roster's last heartbeat, the landings, the armed defaults. */
export const awakeFacts = () => ({ lastHeardAt: lastHeardAt(), landings: workRunning(), armedDefaults: defaultsDue(listItems(), Infinity).length });

/**
 * The held-port message (A1, spec 7): the holder by pid and version when it is a deck, and named as
 * not one when not. The version is whatever answered on the port, so it is kept to one line.
 */
async function whoHolds(url) {
  const holder = await probeDeck(url);
  if (holder.state === 'deck') {
    const version = oneLine(holder.version ?? 'unknown');
    return `[deck] a deck is already serving ${url} (pid ${holder.pid}, version ${version}); nothing to start`;
  }
  if (holder.state === 'none') return `[deck] ${url} was held a moment ago and nothing answers on it now; start again`;
  return `[deck] ${url} is held by another program, not a deck (${holder.why}); free the port and start again`;
}

/**
 * L1: an uncaught exception or an unhandled rejection writes `[deck] crashed:` and the stack
 * through the stderr tee, so it lands in deck.log before the process goes, then runs the
 * same `shutdown` a signal does and exits 1. Not serving on: Node documents a process past
 * an uncaught exception as in an undefined state. `shutdown` ends in `process.exit(0)`, so
 * the 1 is set from the `exit` event, which runs after that call and before the process
 * ends; the unref'd timer is the bound when `server.close` never calls back.
 */
function exitOnCrash(shutdown) {
  let crashed = false;
  const crash = (err) => {
    console.error('[deck] crashed:', err?.stack ?? err);
    if (crashed) return;
    crashed = true;
    process.on('exit', () => {
      process.exitCode = 1;
    });
    setTimeout(() => process.exit(1), CRASH_EXIT_MS).unref();
    try {
      shutdown();
    } catch (closeErr) {
      console.error('[deck] the crash shutdown failed:', closeErr?.stack ?? closeErr);
      process.exit(1);
    }
  };
  process.on('uncaughtException', crash);
  process.on('unhandledRejection', crash);
}

export async function main() {
  // Before any git runs: no git the daemon spawns in a repository is one planted there (spec 7).
  searchPathOnly();
  // Before the log or anything else lands in it: another user on the box cannot list or read the store (L6).
  privateDir(storeDir(), {
    onKept: (err) => console.error(`[deck] store dir ${storeDir()} keeps the mode its owner set: ${err.message}`),
  });
  logToStore();
  // Read before the port is bound: a bad --leash must not leave a deck nobody holds.
  const leash = leashFrom(process.argv.slice(2), process.env, { ppid: process.ppid, daemonFile: fileURLToPath(import.meta.url) });

  // Before the first page or timer asks which runs are live: that check never reads the process list on this thread
  // (deck-never-blocks L3), and a run the read finds dead repaints the pages.
  judgeOffMain({ read: readTable, onDead: () => announceChange('run-dead') });

  let server;
  try {
    // The exit route closes the deck through the same shutdown a signal runs, declared below.
    server = await startDaemon({ exit: () => shutdown() });
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    console.error(await whoHolds(deckUrl()));
    process.exitCode = 1;
    return;
  }
  const pidFile = path.join(storeDir(), 'deck.pid');
  const pidLine = `${process.pid} ${server.address().port}`;
  const dropPidFile = () => {
    try {
      if (fs.readFileSync(pidFile, 'utf8') === pidLine) fs.rmSync(pidFile);
    } catch {
      /* gone, or unreadable: a deck.pid whose port no longer answers its pid is ignored by restore */
    }
  };
  // Before the first await below: an exit request or a signal can come while the rest of the start waits (landing-fixes spec 17).
  // Parked `deck_wait` requests hold their connections open, so a plain close would sit here
  // until every one of them timed out. They are all long polls with nothing to lose: cut them and go.
  const shutdown = () => {
    server.closeAllConnections();
    server.close(() => {
      dropPidFile();
      closeStore(storeDir()); // its log is moved into it, so the directory holds one whole file
      process.exit(0);
    });
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);
  // Before the first request is read, and with the port ours, so no other deck serves this store: a real `deck.json`
  // moves into the database, and the database stays open (deck-in-memory L5). A store it refuses is said on every page.
  try {
    held('start:store', () => openOrRecover(storeDir()));
  } catch (err) {
    console.error('[deck] the store did not open:', err.message);
  }
  // The view worker loads when a client comes to follow the deck, not here: even an empty one is 9 MB an idle deck has no room for.
  changes.on('newListener', (event) => {
    if (event === CHANGED_FOR_BROWSER) startViews();
  });
  // This start's own writes are one to a turn, behind the requests already in line, so they are no hold of their own (spec 4).
  const turn = startTurns();

  console.error(`[deck] serving ${deckUrl()} (pid ${process.pid})`);
  // The code this deck runs, as its health route names it, so a trace says which deck took each step (crew-handoff-trace spec 9).
  const { root, version } = healthOf();
  step({ step: 'deck started', root, version });

  // Names this deck and its port in its store dir, so `pilot store restore` asks that port (store-durability
  // spec 9). Here and not in `startDaemon`, whose in-process test servers serve no store dir of their own.
  // Before anything below writes the store; and never over a line whose port answers another live deck.
  try {
    const other = await storePid({ dir: storeDir() });
    if (Number.isInteger(other) && other !== process.pid) {
      console.error(`[deck] ${pidFile} names deck ${other}, which answers on its port; left as it is`);
    } else {
      atomicWriteFileSync(pidFile, pidLine);
      // Beside it, the open file for this port: the only way a browser gets in (deck-token A2).
      try {
        writeOpenFile(storeDir(), `http://${DECK_HOST}:${server.address().port}`, ensureSecret(storeDir()));
      } catch (err) {
        console.error('[deck] no open file for this deck; `pilot deck --rotate` writes one:', err.message);
      }
    }
  } catch (err) {
    console.error(`[deck] ${pidFile} could not be written; restore sees this deck only on its port:`, err.message);
  }

  // Here and not in `startDaemon`, which the suite calls: a test daemon must never tick (L1).
  startLoopSampler();
  mark('start'); // the rest of this start, up to its first await or tick
  const timed = (name, schedule) => (fn, ms) => schedule(() => held(`timer:${name}`, fn), ms);
  startUsageLog({ schedule: timed('usage-log', setTimeout) });
  startCallLog({ schedule: timed('call-log', setTimeout) });
  startMemoryLog('daemon', { schedule: timed('memory-log', setInterval) });
  // Noted before any press is read, written on its turn: a live land child is re-adopted (never-stuck spec 21) and every other landing reads
  // interrupted (spec 7), in adoptLandings' one sweep, so no second sweep can interrupt a child that exits between them;
  // the queued ones start after it. A press while its list is read lands as any other (deck-never-blocks L8).
  void adoptLandings({ announce: announceChange, table: readTable, turn });
  // A command the last deck started ended with it, and never starts again (run-from-deck spec 10).
  turn('lost-runs')
    .then(() => loseRuns().length > 0 && announceChange('run'))
    .catch((err) => console.error('[deck] the commands the last deck left could not be marked:', err?.message ?? err));
  if (isWindows()) windowsAsks(); // read now, so the first marked card drawn has the answer
  // The recorded lander is adopted, never doubled, and a hung one killed by its pid; each minute after, the same pass
  // hears an exit this daemon has no listener for (standing-lander spec 10, A4), after a try for each explorer the usage limit held back.
  const tellWait = waitTeller(announceChange);
  const landers = () => {
    retryExplorers({ announce: announceChange });
    return reconcileLanders({ announce: announceChange }).then(tellWait);
  };
  void turn('landers').then(landers);
  timed('landers', setInterval)(landers, LANDER_RECONCILE_MS).unref();
  // A reported break gets its agent on the same clock; every deck but the user's is leashed, and off by default (self-right L4, L9).
  const rights = { scratch: Boolean(leash), announce: announceChange };
  const selfRights = () => tickRights(rights).then(tellWait);
  void turn('self-rights').then(selfRights);
  timed('self-rights', setInterval)(selfRights, LANDER_RECONCILE_MS).unref();
  // A stopped ticket's dev servers stop on the same clock, at the start too for a stop no deck saw (stop-dev-servers L1, L2).
  const servers = () => tickServers({ scratch: Boolean(leash), announce: announceChange });
  void turn('servers').then(servers);
  timed('servers', setInterval)(servers, LANDER_RECONCILE_MS).unref();
  // A reminder whose point has come tells the pilot, on the same clock; one that came while no deck was up, at this start (system-reminders spec 7).
  const remind = () => {
    try {
      tickReminders(rights);
    } catch (err) {
      console.error('[deck] the reminders could not be read:', err.message);
    }
  };
  void turn('reminders').then(remind);
  timed('reminders', setInterval)(remind, LANDER_RECONCILE_MS).unref();
  // Red CI that nobody holds opens a right (self-right spec 2): at the start too, since no deck was up to see it (E11).
  const scan = () => tickScan({ scratch: rights.scratch });
  void turn('red-scan').then(scan);
  timed('red-scan', setInterval)(scan, SCAN_EVERY_MS).unref();
  // Old closed items move to the month archive here and daily, never from writeDeck or startDaemon (store-durability L4).
  const archive = () => {
    try {
      const { moved } = archiveOld();
      if (moved.length) console.error(`[deck] archived ${moved.length} closed item${moved.length === 1 ? '' : 's'} over a day old`);
    } catch (err) {
      console.error('[deck] the old closed items could not be archived:', err.message);
    }
    try {
      dropOldRights(Date.now());
    } catch (err) {
      console.error('[deck] the old self-rights could not be dropped:', err.message);
    }
    dropOldEndings(Date.now());
  };
  timed('archive', setInterval)(archive, ARCHIVE_EVERY_MS).unref();
  startBackups(); // now and hourly, in a process of its own (deck-in-memory A1)
  // A wait stuck past the stall age under a live registered run is stopped and its repository told (wait-deadlines S3, A1).
  const stallAgeS = stallAgeOf(process.env, Boolean(leash));
  const note = (repo, line) => {
    try {
      noteStall(repo, line);
    } catch (err) {
      console.error(`[deck] ${line}, and the line could not be noted:`, err.message);
    }
  };
  const stop = (rows, table) => offMain('./stalled-waits.mjs', 'stopStalled', rows, table);
  let reaping = false;
  const reap = async () => {
    if (reaping) return; // the last scan is still reading or stopping
    reaping = true;
    try {
      for (const line of await reapStalled({ read: readTable, runs: listLiveRuns, stop, note, stallAgeS })) console.error(`[deck] ${line}`);
    } catch (err) {
      console.error('[deck] the stalled-wait scan failed:', err?.message ?? err); // a scan never takes the deck down
    } finally {
      reaping = false;
    }
  };
  timed('stalled-waits', setInterval)(reap, Math.min(STALL_SCAN_MS, stallAgeS * 1000)).unref();
  // A gate2 that landed under the last daemon and was left open is resolved; never a report (lander S15).
  closeLandedAtStart({ turn, announce: announceChange }).catch((err) => console.error('[deck] the landed gate2s a restart left open could not be resolved:', err.message));
  // An export since the last notice is told once, where the user is (portable-store spec 10); never a refusal to start.
  turn('exported')
    .then(() => noticeExported(storeDir(), postItem) && announceChange('exported'))
    .catch((err) => console.error('[deck] the store export could not be noticed:', err.message));
  console.error(readUsageSwitch().enabled ? `[deck] logging on, ${storeDir()}` : '[deck] logging off (pilot logging on)');
  // The start's archive pass writes behind the requests already in line: a reply among them may reopen a thread it would move.
  void turn('archive').then(archive);

  // Every deck but the user's dies with its starter (L1, L2).
  if (leash) {
    console.error(`[deck] leashed to pid ${leash.pid} and ${leash.paths.join(', ')}`);
    holdLeash(leash, (why) => {
      console.error(`[deck] leash broke: ${why}; closing`);
      shutdown();
    });
  } else {
    holdUsersDeckIdle(server, () => {
      console.error('[deck] idle for 10 minutes: no session, no landing, no request; closing');
      shutdown();
    });
    // Only the user's deck keeps the machine awake while work is in flight (stay-awake L2); its holder dies with it.
    const awake = holdAwake({ facts: () => held('timer:awake', awakeFacts), spawn: startProgram, platform: hostPlatform(), pid: process.pid });
    process.on('exit', () => awake.stop());
  }
  // Last, once `shutdown` exists: a crash closes the deck the way a signal does, and exits 1 (L1).
  exitOnCrash(shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[deck] failed to start:', err);
    process.exit(1);
  });
}
