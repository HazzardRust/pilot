/**
 * The idle rule (process-gc L2, ADR 0136): the user's deck exits once 10 minutes pass with no
 * `claude` process in the process table, no landing running and no HTTP request. The table is
 * read last and only when the other two already hold, so an active deck never spawns a reader; the
 * other two are looked at again once it is in, since a read may take seconds (deck-never-blocks L9).
 * Every other daemon holds a leash instead (`leash.mjs`) and never runs this.
 */

import { isClaude } from './procs.mjs';

export const IDLE_MS = 10 * 60_000;

const DEFAULT_INTERVAL_MS = 60_000;

/** True only when all three hold; `sessions` is read lazily, never when either of the others is live. */
export function isIdle({ now, lastRequestAt, landings, sessions }) {
  return now - lastRequestAt >= IDLE_MS && landings === 0 && sessions() === 0;
}

/** Ticks every `intervalMs`, one check at a time; calls `onIdle` once when `isIdle` holds. `table` may answer a promise. Returns stop(). */
export function holdIdle({ lastRequestAt, landings, table, onIdle, now = Date.now, intervalMs = DEFAULT_INTERVAL_MS }) {
  const sessionsNow = async () => {
    try {
      return (await table()).filter(isClaude).length;
    } catch (err) {
      // A table that cannot be read proves nothing is idle: stay, and try again next tick.
      console.error(`[deck] idle check: cannot read the process table (${String(err?.message ?? err).split('\n')[0]}); staying up`);
      return Infinity;
    }
  };
  const idleWith = (sessions) => isIdle({ now: now(), lastRequestAt: lastRequestAt(), landings: landings(), sessions: () => sessions });
  let reading = false;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearInterval(timer);
  };
  const timer = setInterval(async () => {
    if (reading || !idleWith(0)) return;
    reading = true;
    const sessions = await sessionsNow();
    reading = false;
    if (stopped || !idleWith(sessions)) return;
    stop();
    onIdle();
  }, intervalMs);
  // The server keeps the daemon alive; the idle tick alone never should.
  timer.unref();
  return stop;
}
