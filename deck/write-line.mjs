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

/** Writes wait until `until` settles, however it settles: a failed warm-up costs the first write its time, never the write. */
export const holdWrites = (until) => join(until.then(() => {}, () => {}));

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
