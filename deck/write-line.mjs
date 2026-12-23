/**
 * The line writes stand in while the deck warms its store encoder (deck-never-blocks S15): a store write encodes the
 * whole deck in one hold, so one that ran before the warm-up ended would do all it had left. Each writer that asks gets
 * a turn of the event loop of its own, in the order they asked, so the ones let go do not add up to one hold either.
 * With nothing to wait for, a turn is given at once. Reads never ask.
 */

import { setImmediate as nextTurn } from 'node:timers/promises';

import { charged, mark } from './hold-log.mjs';

/** The last turn given out, or null when a write need not wait. */
let last = null;

/** Puts `turn` at the end of the line; the line is gone once its last turn has come. */
function join(turn) {
  last = turn;
  void turn.then(() => {
    if (last === turn) last = null;
  });
}

/** How long a write waits for the warm-up at most, well past the 0.5 to 1.5 s it takes. */
const WARM_LIMIT_MS = 2_500;

/**
 * Writes wait until `until` settles or `limitMs` is up, and what this answers settles then too. A warm-up that failed
 * or never ends says so in one line: it costs the first write its time, never the write.
 */
export function holdWrites(until, { limitMs = WARM_LIMIT_MS, log = console.error } = {}) {
  const without = (why) => log(`[deck] the store encoder's warm-up ${why}; the writes waiting for it go on without it`);
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(without(`had not ended after ${limitMs} ms`)), limitMs);
  });
  const turn = Promise.race([until.catch((err) => without(`failed (${err?.message ?? err})`)), late]).finally(() => clearTimeout(timer));
  join(turn);
  return turn;
}

/** `value` once it is the caller's turn to write; what the caller then does is charged to the name it asked under. */
export function writeTurn(value) {
  if (last === null) return value;
  const name = charged();
  const turn = last.then(() => nextTurn());
  join(turn);
  return turn.then(() => {
    mark(name);
    return value;
  });
}
