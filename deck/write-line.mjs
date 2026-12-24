/**
 * The line writes stand in while the deck warms its store encoder (deck-never-blocks S15): a store write encodes the
 * whole deck in one hold, so one that ran before the warm-up ended would do all it had left. Each writer that asks gets
 * a turn of the event loop of its own, in the order they asked, so the ones let go do not add up to one hold either.
 * With nothing to wait for, a turn is the next pass of the loop, never the caller's own (S17). Every request with a body asks, `deck_read` and `deck_wait` included;
 * pages and other GETs never do, but for a thread whose notice opening it clears.
 */

import { setImmediate as nextTurn, setTimeout as sleep } from 'node:timers/promises';

import { charged, mark } from './hold-log.mjs';

/** The last turn given out, or null when none is out. */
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

/**
 * The turns of the writes a start itself makes, behind `warmed` and the requests that waited for it: `turn(name)` settles
 * in a pass of the loop of its own, charged to `start:<name>`. One chain, so each joins the line only once the one before
 * it has its turn, and a request that asks meanwhile goes between two of them.
 */
export function startTurns(warmed) {
  let before = warmed;
  return (name) => (before = before.then(() => writeTurn()).then(() => mark(`start:${name}`)));
}

/** `value` once it is the caller's turn to write; what the caller then does is charged to the name it asked under. */
export function writeTurn(value) {
  const name = charged();
  const turn = (last ?? Promise.resolve()).then(() => nextTurn());
  join(turn);
  return turn.then(() => {
    mark(name);
    return value;
  });
}

/** The longest a page waits to hear of a change while others are still in line. */
const PAGES_HEAR_MS = 250;

/**
 * `tell`, called once for the changes a line of writes makes, not once each: a turn apart, every notice would cost each
 * page a refresh of its own (S18). The first is told at once, as is any with nobody in line; those after it are one
 * notice, when the line empties or `boundMs` later, so writes that never stop still reach the pages.
 */
export function tellPagesOf(tell, { boundMs = PAGES_HEAR_MS } = {}) {
  let toldAt = -Infinity;
  let owed = false;
  return function tellPages() {
    if (last === null || performance.now() - toldAt >= boundMs) {
      toldAt = performance.now();
      owed = false;
      return tell();
    }
    if (owed) return;
    owed = true;
    const leftMs = Math.ceil(toldAt + boundMs - performance.now());
    void Promise.race([last, sleep(leftMs, null, { ref: false })]).then(() => {
      if (!owed) return; // a later change told the pages meanwhile
      owed = false;
      tellPages();
    });
  };
}
