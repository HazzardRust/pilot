/**
 * `pilot timings [--repo <dir>]` (smaller-start-prompt S8, spec 10): how long a ticket's tail takes, from the
 * Gate 1 press to the gate2 post, as the median over the directory's run records that hold both stamps.
 * Read-only: the records come from the deck store this user's deck reads.
 */

import path from 'node:path';
import { parseArgs } from 'node:util';

import { medianGate } from '../deck/run-times.mjs';
import { recordsFor } from '../deck/store.mjs';

const USAGE = 'usage: pilot timings [--repo <dir>]\n';

export function main(argv, { cwd = process.cwd(), out = process.stdout, err = process.stderr } = {}) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { repo: { type: 'string' } }, allowPositionals: false }));
  } catch (error) {
    err.write(`pilot timings: ${error.message}\n${USAGE}`);
    return 1;
  }
  const repo = path.resolve(cwd, values.repo ?? '.');
  const records = recordsFor(repo);
  const median = medianGate(records);
  if (median === null) {
    out.write(`Gate 1 -> gate2: no run record in ${repo} holds both a Gate 1 press and a gate2 post\n`);
    return 0;
  }
  const runs = records.filter((record) => record?.gate1At !== undefined && record?.gate2At !== undefined).length;
  out.write(`Gate 1 -> gate2 median ${Math.round(median / 60_000)} min over ${runs} runs\n`);
  return 0;
}
