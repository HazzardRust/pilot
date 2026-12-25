/**
 * What the real `runGate` prints and answers for a suite of a given size (landing-fixes S2), so no test
 * types the gate's lines by hand. No process is started: the suite is lines in the spawn file.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { runGate } = await import('../../gate.mjs');

/** A directory of the test's own, removed when it ends. */
export function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-spawns-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A spawn file in a fresh directory holding `lines`. */
export function spawnFile(t, lines) {
  const file = path.join(scratch(t), 'spawns.txt');
  fs.writeFileSync(file, lines.map((line) => `${line}\n`).join(''));
  return file;
}

/**
 * Runs the gate on a suite that started `git` git and `node` node processes and ended with `run`; `cargo` is what a
 * Rune step answers. `options` are `runGate`'s own. The gate is the outer one, as a landing's is, whatever runs this
 * test; `nested` makes it one inside a gate. Answers `{ out, status }`, `out` what went to stdout; an `out` list passed in
 * is filled as the gate prints, for one that throws.
 */
export function gateRun(t, { git, node = 0, run = { status: 0 }, cargo, nested = false, out = [], ...options }) {
  const file = spawnFile(t, []);
  const inherited = process.env.PILOT_GATE_HOME_STORE;
  if (nested) process.env.PILOT_GATE_HOME_STORE = 'the outer gate';
  else delete process.env.PILOT_GATE_HOME_STORE;
  const write = t.mock.method(process.stdout, 'write', (text) => out.push(text) && true);
  try {
    const status = runGate([], {
      spawns: file,
      read: () => [],
      deckPid: () => null,
      slot: () => ({ slot: 1, release() {} }),
      spawn: (command) => {
        if (command !== process.execPath) return cargo;
        fs.writeFileSync(file, '1 git a.test.mjs\n'.repeat(git) + '1 node a.test.mjs\n'.repeat(node));
        return run;
      },
      ...options,
    });
    return { out: out.join(''), status };
  } finally {
    write.mock.restore();
    if (inherited === undefined) delete process.env.PILOT_GATE_HOME_STORE;
    else process.env.PILOT_GATE_HOME_STORE = inherited;
  }
}
