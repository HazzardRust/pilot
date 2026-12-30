/**
 * A wait for a turn in the middle of a landing's test run (test-turns spec 6). A file of its own: the runs of
 * limited-run.test.mjs already take most of the 60 s one file has.
 */

import { scratch } from './lib/scratch.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { limitedRun } = await import('../limited-run.mjs');

test('a wait stops the count of the total limit and does not start it again', (t) => {
  const cwd = scratch(t);
  // A busy waiter's looks at its turn are seconds apart: between two touches of the clock it still waits.
  fs.writeFileSync(path.join(cwd, 'works.mjs'), `const { landingStep, touchClock } = await import(${JSON.stringify(new URL('../limited-run.mjs', import.meta.url).href)});
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
await pause(3000);
landingStep('waiting');
for (let look = 0; look < 2; look += 1) {
  await pause(2500);
  touchClock(process.env.PILOT_CLOCK);
}
landingStep('turn');
console.log('its turn came');
await pause(4500);`);
  const log = path.join(cwd, 'log');
  const fd = fs.openSync(log, 'w');
  let ran;
  try {
    ran = limitedRun('node works.mjs', { cwd, env: process.env, fd, limitMs: 5000 });
  } finally {
    fs.closeSync(fd);
  }

  assert.match(fs.readFileSync(log, 'utf8'), /its turn came/, 'the wait is free, though work and wait together pass the limit');
  assert.equal(ran.error?.limit, 'total', 'the work before the wait counts with the work after it');
});
