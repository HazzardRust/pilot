/**
 * The child of `store-takeover.test.mjs` and `store-safety.test.mjs`: takes over the store in `dir` and stops with
 * nothing built yet, or, with `read` or `written` as `end`, writes it back and stops after that step. It says so with the file `held`, waits for `arrived`, gives the other process 1.5 s to go past it, writes `leaving`, then
 * finishes, or dies there when `end` is `killed`.
 *
 * `node take-over-holder.mjs <dir> <end>`; with no arguments it does nothing, since the gate's glob runs it too.
 */
import fs from 'node:fs';
import path from 'node:path';

import { writeBack } from '../../store-back.mjs';
import { takeOver } from '../../store-takeover.mjs';

const [dir, end] = process.argv.slice(2);
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const back = ['read', 'written'].includes(end);

if (dir) {
  (back ? writeBack : takeOver)(dir, (step) => {
    if (step !== (back ? end : 'kept')) return;
    fs.writeFileSync(path.join(dir, 'held'), '');
    while (!fs.existsSync(path.join(dir, 'arrived'))) sleep(10);
    sleep(1500);
    fs.writeFileSync(path.join(dir, 'leaving'), '');
    if (end === 'killed') {
      process.kill(process.pid, 'SIGKILL');
      sleep(60_000); // never goes on, however late the signal lands
    }
  });
}
