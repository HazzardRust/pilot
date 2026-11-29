/**
 * The leash (process-gc L1-L4): what ends a daemon nobody needs any more. A daemon that is not
 * the user's deck holds one: a pid, its own `daemon.mjs`, and any `--leash-dir`. Within one poll
 * of the pid exiting or a path vanishing, the holder is told, and closes and exits. It lives in
 * the process it holds (L1), so it needs no supervisor running. It is read from the command line
 * and never from env (L4), so another process can read it from the process table.
 */
import fs from 'node:fs';

import { isRunning } from './runs.mjs';
import { DECK_PORT } from './tools.mjs';

const DEFAULT_INTERVAL_MS = 2000;

const positiveInt = (value) => (/^[1-9]\d*$/.test(String(value ?? '')) ? Number(value) : null);

/** The value after `flag` in `argv`, undefined when the flag is absent; throws when it has none. */
function flagValue(argv, flag) {
  const at = argv.indexOf(flag);
  if (at === -1) return undefined;
  const value = argv[at + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
  return value;
}

/**
 * The leash this daemon holds: null for the user's deck (`DECK_PORT` and no `--leash`, L2), else
 * the `--leash` pid or the parent's, its own file, and the `--leash-dir` when given.
 */
export function leashFrom(argv, env, { ppid, daemonFile }) {
  const raw = flagValue(argv, '--leash');
  const dir = flagValue(argv, '--leash-dir');
  const port = env.PILOT_DECK_PORT?.trim() ? Number(env.PILOT_DECK_PORT) : DECK_PORT;
  if (raw === undefined && port === DECK_PORT) return null;
  const pid = raw === undefined ? ppid : positiveInt(raw);
  if (pid === null) throw new Error(`--leash ${raw} is not a pid`);
  return { pid, paths: [daemonFile, ...(dir === undefined ? [] : [dir])] };
}

/** Polls `leash` every `intervalMs`; calls `onGone` once with the reason it broke. Returns stop(). */
export function holdLeash(leash, onGone, { intervalMs = DEFAULT_INTERVAL_MS, alive = isRunning, exists = fs.existsSync } = {}) {
  const timer = setInterval(() => {
    const why = !alive(leash.pid) ? `pid ${leash.pid} has exited` : leash.paths.filter((p) => !exists(p)).map((p) => `${p} is gone`)[0];
    if (why === undefined) return;
    clearInterval(timer);
    onGone(why);
  }, intervalMs);
  // The server keeps the daemon alive; the leash alone never should.
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * One leash per `[pid, line]` whose pid is not null, all on one poll each; `onGone(line)` is called once, with the line
 * of the first to break (idle-listen S6). Returns stop(), which lets go of every one.
 */
export function holdLeashes(held, onGone, options) {
  let broke = false;
  const once = (line) => () => {
    if (broke) return;
    broke = true;
    onGone(line);
  };
  const stops = held.filter(([pid]) => pid !== null).map(([pid, line]) => holdLeash({ pid, paths: [] }, once(line), options));
  return () => stops.forEach((stop) => stop());
}

/** The session's pid from `CLAUDE_PID` (L3), or null when it is not a positive integer. */
export function sessionPid(env) {
  return positiveInt(env.CLAUDE_PID);
}

/**
 * The pid a process was started by, to leash on (idle-listen S6), or null when it is no such pid: 1 is init, which a
 * POSIX orphan is already handed to and which never exits, so a leash on it would hold nothing.
 */
export function parentPid(ppid) {
  const pid = positiveInt(ppid);
  return pid === 1 ? null : pid;
}
