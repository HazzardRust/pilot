#!/usr/bin/env node
/**
 * pins-remeasured S3, spec 4: runs a test file 50 times, one after another, while one busy loop
 * per core keeps every core loaded, and prints how many runs passed as `<k>/50 pass`.
 *
 *   node docs/design/pins-remeasured/load-runs.mjs [test file] [--per-core <n>]
 *
 * The file defaults to deck/test/classifier-log.test.mjs, `--per-core` to 1 busy loop per core.
 * The busy loops are worker threads of this process, so they end with it. Exits 1 when any run
 * fails.
 */

import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const RUNS = 50;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const flag = args.indexOf('--per-core');
const perCore = flag === -1 ? 1 : Number(args.splice(flag, 2)[1]);
if (!Number.isInteger(perCore) || perCore < 1) {
  console.error('usage: load-runs.mjs [test file] [--per-core <n>]');
  process.exit(2);
}
const file = path.resolve(args[0] ?? path.join(root, 'deck/test/classifier-log.test.mjs'));

const loops = os.availableParallelism() * perCore;
const busy = Array.from({ length: loops }, () => new Worker('for (;;) {}', { eval: true }));
console.log(`${loops} busy loops; ${RUNS} runs of ${file}`);

let passed = 0;
try {
  for (let run = 1; run <= RUNS; run++) {
    const result = spawnSync(process.execPath, ['--test', file], { cwd: root, encoding: 'utf8' });
    if (result.status === 0) {
      passed++;
      continue;
    }
    // The spec reporter marks each failed test `✖ <name> (<ms>)`, once in place and once in its
    // closing summary.
    const failures = [
      ...new Set(
        `${result.stdout}${result.stderr}`
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => /^(✖|not ok\b)/.test(line) && !/failing tests:$/.test(line)),
      ),
    ];
    console.log(`run ${run} failed (exit ${result.status}): ${failures.slice(0, 4).join(' | ')}`);
  }
} finally {
  await Promise.all(busy.map((worker) => worker.terminate()));
}

console.log(`${passed}/${RUNS} pass`);
process.exitCode = passed === RUNS ? 0 : 1;
