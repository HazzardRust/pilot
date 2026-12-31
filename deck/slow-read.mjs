/**
 * A slow read (handoff-trace spec 5): a `deck_read` the deck took over a second to handle,
 * or one met with an event-loop delay over a second, leaves one line in `deck.log`
 * through the daemon's stderr tee. Both clocks, so a starved deck that answers a read
 * quickly after its client gave up still says so. The line carries the two numbers and
 * nothing of the request.
 */
import { TICK_MS, tick } from './hold-log.mjs';

const SLOW_MS = 1000;

// Sampled every `TICK_MS`; the timer is unref'd, so it never holds a process open. Not
// `monitorEventLoopDelay`: it records a stall only at its next tick, and Windows serves a
// request that waited through a stall in the same loop pass, before any timer runs, so the
// read saw none of it (S4). The stall since the last tick is counted at the read instead.
let lastTick = performance.now();
let maxDelay = 0;

/** Starts the sampler; the daemon calls it once, so a CLI process that imports this samples nothing. */
export function startLoopSampler() {
  lastTick = performance.now();
  tick(lastTick);
  setInterval(() => {
    const now = performance.now();
    maxDelay = Math.max(maxDelay, now - lastTick - TICK_MS);
    lastTick = now;
    tick(now, setImmediate); // the hold log's own clock: a slow read never resets it; said after the pass serves who waited
  }, TICK_MS).unref();
}

/** The largest event-loop delay in ms since the last call, the stall still running included, then the record starts again. */
export function loopDelayMax() {
  const now = performance.now();
  const ms = Math.round(Math.max(maxDelay, now - lastTick - TICK_MS, 0));
  maxDelay = 0;
  lastTick = now;
  return ms;
}

/** Says the slow-read line for a `deck_read` over `SLOW_MS` by either clock; true when it did. */
export function noteToolTime(name, ms, loopDelayMs, say = (line) => console.error(line)) {
  if (name !== 'deck_read' || (ms <= SLOW_MS && loopDelayMs <= SLOW_MS)) return false;
  say(`[deck] slow deck_read ${Math.round(ms)} ms, event-loop delay max ${Math.round(loopDelayMs)} ms`);
  return true;
}
