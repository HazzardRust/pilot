/**
 * Holds the write line with an ordinary write turn that has not ended yet: that turn's pass of the loop, and only that
 * one, waits for the returned function. Every write asked for after the call stands behind it, in order.
 */
import { syncBuiltinESMExports } from 'node:module';
import timers from 'node:timers/promises';

import { writeTurn } from '../../write-line.mjs';

export async function holdLine() {
  let end;
  let begun;
  const held = new Promise((resolve) => (end = resolve));
  const taken = new Promise((resolve) => (begun = resolve));
  const nextPass = timers.setImmediate;
  timers.setImmediate = () => {
    timers.setImmediate = nextPass;
    syncBuiltinESMExports();
    begun();
    return held.then(() => nextPass());
  };
  syncBuiltinESMExports();
  void writeTurn();
  await taken; // before the caller asks the loop for a pass of its own
  return end;
}
