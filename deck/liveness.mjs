/**
 * Whether a run's session is still there.
 *
 * Liveness is the session's pid, asked of the operating system at the moment
 * the question is put. That is deliberately the cheapest answer that works on
 * Windows as well as POSIX: no heartbeat to keep alive, no timer in the daemon,
 * no state to expire, and a session that is killed hard (which is how a Claude
 * Code session usually ends) disappears from the deck without having had to say
 * goodbye. Pids are reused, though, and the answer gates more than a row on a
 * page: `pilot update` refuses while a run is live, a hook treats any session in
 * a live run's repository as the pilot's, and the repository's tab cannot be
 * removed. After a reboot a dead run's pid can belong to a system service for
 * days (issue #252). So a live pid is the run's only if that process started no
 * later than the run did: the pid is the stdio client's, which is up before it
 * registers, so a process that started afterwards is somebody else's. The start
 * comes from the process table once per run and pid, and is remembered, because
 * a process's start never changes and reading the table on Windows costs a
 * PowerShell.
 *
 * That read holds its thread for up to two seconds, so the daemon opts out of it (deck-never-blocks L3, L5):
 * after `judgeOffMain` an unjudged run is live until a read made elsewhere lands and judges it, and its view
 * worker is told main's verdicts with `useVerdicts`. Every other process reads in place; one that forgot to opt
 * in would be slow, never wrong.
 */

import os from 'node:os';

import { processTable } from './procs.mjs';

/**
 * Whether that process is still there. Signal 0 performs the permission and
 * existence checks without delivering anything, on Windows as on POSIX. EPERM
 * means the process exists and belongs to someone else, which is still alive.
 */
export function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/**
 * How far after a run's `startedAt` its pid's process may have started and still
 * be the session that registered it: clock skew, and macOS `etime` counts whole
 * seconds. The same slack as a landing's child (`land-child.mjs`).
 */
export const START_SLACK_MS = 60_000;

/** How long one read of the host's process table answers for: each read on Windows starts a PowerShell. */
const TABLE_REUSE_MS = 10_000;

/** How long a process table that failed to read is not asked again. */
const TABLE_RETRY_MS = 60_000;

/**
 * Whether a run's pid is its own process, by `<pid> <startedAt>`: true while it
 * is, false once it is another's. A process's start never changes, so neither
 * answer does while the pid stays alive; an entry is dropped when the pid is
 * found dead.
 */
const ownerVerdicts = new Map();

const ownerKey = (run) => `${run.pid} ${run.startedAt}`;

/**
 * Records that `run`'s pid is its session: the store calls it as the session
 * registers, when the pid has just spoken for itself. Runs this process saw
 * register never cost a table read.
 */
export function vouchFor(run, verdicts = ownerVerdicts) {
  verdicts.set(ownerKey(run), true);
}

const hostTableState = { rows: null, at: -Infinity, failedAt: -Infinity };

/** The rows last read, their ages moved on by the time since. */
function rowsNow() {
  const moved = (Date.now() - hostTableState.at) / 1000;
  return hostTableState.rows.map((row) => ({ ...row, ageS: row.ageS + moved }));
}

/**
 * The host's process table, one read shared for `TABLE_REUSE_MS` and not asked
 * again for `TABLE_RETRY_MS` after it fails.
 */
function hostTable() {
  const now = Date.now();
  if (now - hostTableState.failedAt < TABLE_RETRY_MS) throw new Error('the process table failed to read a moment ago');
  if (now - hostTableState.at >= TABLE_REUSE_MS) {
    try {
      hostTableState.rows = processTable();
      hostTableState.at = Date.now();
    } catch (err) {
      hostTableState.failedAt = Date.now();
      throw err;
    }
  }
  return rowsNow();
}

/** Where a run with no verdict finds its rows: read in place, unless this process opted out of that. */
let rowsFor = hostTable;

/**
 * From here on this process never reads the table itself: an unjudged run is live, unremembered, and starts one
 * `read()` (a promise of the rows), whose landing judges every run asked about meanwhile and calls `onDead` once if
 * any of them is gone. Only the daemon calls this (deck-never-blocks L3, L4).
 */
export function judgeOffMain({ read, onDead }) {
  const waiting = new Map();
  let reading = false;

  const judge = () => {
    reading = false;
    const asked = [...waiting.values()];
    waiting.clear();
    const dead = asked.filter((run) => !isLive(run, { table: rowsNow }));
    if (dead.length > 0) onDead();
  };

  const start = async () => {
    reading = true;
    // The rows are dated by the question, not the landing: a landing held up would make a session look
    // started later than it was, and so not the run's. Past the slack (the machine slept) they judge nobody.
    const askedAt = Date.now();
    try {
      const rows = await read();
      if (Date.now() - askedAt > START_SLACK_MS) throw new Error('its rows came too late to judge by');
      Object.assign(hostTableState, { rows, at: askedAt });
    } catch (err) {
      reading = false;
      waiting.clear();
      hostTableState.failedAt = Date.now();
      console.error(`[deck] the process list could not be read; unjudged runs stay live: ${err.message}`);
      return;
    }
    try {
      judge();
    } catch (err) {
      console.error('[deck] the runs found dead could not be announced:', err);
    }
  };

  rowsFor = (run) => {
    const now = Date.now();
    if (now - hostTableState.at < TABLE_REUSE_MS) return rowsNow();
    if (now - hostTableState.failedAt < TABLE_RETRY_MS) return null;
    waiting.set(ownerKey(run), run);
    if (!reading) void start();
    return null;
  };
}

/** Every verdict this process holds, to send with a view job (deck-never-blocks L5). */
export const verdictsNow = () => [...ownerVerdicts];

/** The view worker's side: main's verdicts replace its own, and a run they do not name is live, with no read. */
export function useVerdicts(entries) {
  ownerVerdicts.clear();
  for (const [key, verdict] of entries) ownerVerdicts.set(key, verdict);
  rowsFor = () => null;
}

/**
 * Whether a run's session is still up: its pid alive, asked now and never
 * stored, and that process started no later than the run did (plus slack). The
 * pid is the stdio client's, which is up before it registers, so a process that
 * started afterwards is one the system handed the number to after the session
 * died (issue #252).
 *
 * The start is found the cheapest way that answers: a run that began before the
 * machine last booted is gone without asking anything; this process knows its
 * own start; a run this process saw register is vouched for; only then is the
 * process table read, once per pid and run.
 *
 * Each way the table cannot decide fails towards live, which was the answer
 * before the start check existed: a table that cannot be read or is still being
 * read elsewhere (`null`), a pid missing from it, or a `startedAt` that is not a date. Failing the other way would turn
 * off a real run's Stop gate on the strength of a broken query; this way the
 * worst case is the one #252 reported, and only while the table stays
 * unreadable. Those answers are not remembered, so a later question asks again.
 */
export function isLive(
  run,
  { alive = isRunning, table = rowsFor, now = Date.now(), bootedAt = now - os.uptime() * 1000, self = process, verdicts = ownerVerdicts } = {},
) {
  const key = ownerKey(run);
  if (!alive(run.pid)) {
    verdicts.delete(key);
    return false;
  }
  const known = verdicts.get(key);
  if (known !== undefined) return known;
  const started = Date.parse(run.startedAt);
  if (Number.isNaN(started)) return true;
  const startedBy = (processStart) => {
    const verdict = processStart <= started + START_SLACK_MS;
    verdicts.set(key, verdict);
    return verdict;
  };
  if (started + START_SLACK_MS < bootedAt) return startedBy(bootedAt);
  if (run.pid === self.pid) return startedBy(now - self.uptime() * 1000);
  let rows;
  try {
    rows = table(run);
  } catch {
    return true;
  }
  const row = rows?.find((p) => p.pid === run.pid);
  if (!row || !Number.isFinite(row.ageS)) return true;
  return startedBy(now - row.ageS * 1000);
}

/** The runs whose sessions are still up, in the order they were registered: one table read between them, if any. */
export function liveRuns(runs, { table = rowsFor, ...rest } = {}) {
  let rows;
  const once = (run) => (rows ??= table(run));
  return runs.filter((run) => isLive(run, { ...rest, table: once }));
}
