/** Jobs for `deck/test/off-main.test.mjs`, run through `offMain` on a worker thread: each is synchronous, as a real one is. */
import { DeckRefusal } from '../../store-core.mjs';

/** Holds its thread for `ms`, then answers what it was given and the environment it saw. */
export function block(ms, answer) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  return { answer, env: process.env.OFF_MAIN_TEST };
}

export function refuse(message, status) {
  throw new DeckRefusal(message, status);
}

export function fail(message) {
  throw new TypeError(message);
}

/** Ends the worker without an answer. */
export function die() {
  process.exit(3);
}

/** An answer no thread can be sent. */
export function unsendable() {
  return () => {};
}
