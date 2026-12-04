/**
 * A slow read (handoff-trace spec 5): a `deck_read` the deck took over a second to handle,
 * or one met with an event-loop delay over a second, leaves one line in `deck.log`
 * through the daemon's stderr tee. Both clocks, so a starved deck that answers a read
 * quickly after its client gave up still says so. The line carries the two numbers and
 * nothing of the request.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';

export const SLOW_MS = 1000;

// Sampled every 20 ms; its timer is unref'd, so it never holds a process open.
const histogram = monitorEventLoopDelay({ resolution: 20 });
histogram.enable();

/** The largest event-loop delay in ms since the last call, then the record starts again. */
export function loopDelayMax() {
  const ms = Math.round(histogram.max / 1e6);
  histogram.reset();
  return ms;
}

/** Says the slow-read line for a `deck_read` over `SLOW_MS` by either clock; true when it did. */
export function noteToolTime(name, ms, loopDelayMs, say = (line) => console.error(line)) {
  if (name !== 'deck_read' || (ms <= SLOW_MS && loopDelayMs <= SLOW_MS)) return false;
  say(`[deck] slow deck_read ${Math.round(ms)} ms, event-loop delay max ${Math.round(loopDelayMs)} ms`);
  return true;
}
