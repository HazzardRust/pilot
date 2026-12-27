/**
 * A test run under its own limit (landing-fixes spec 11, 12; L9, A12-A14). `spawnSync`'s own timeout leaves the tests
 * running, so a runner process, this file, keeps the clock and stops the whole tree. A clock is one file's last touch,
 * named by `PILOT_CLOCK`: a wait for a gate slot touches it, so the wait is free. The command gets the run's own clock;
 * the runner touches the one it was given, the landing's, while the run lives, and passes on to it the steps the command wrote.
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { processTable } from '../deck/procs.mjs';
import { isRunning } from '../deck/runs.mjs';
import { hostPlatform, isWindows, killTree } from '../hooks/lib/platform.js';

export const RUN_LIMIT_MS = 30 * 60_000;

/** Touches the clock `file`, if any, making it again when it is gone, never truncating it. One that cannot be touched stops nothing (E19). */
export function touchClock(file) {
  if (!file) return;
  const now = new Date();
  try {
    fs.utimesSync(file, now, now);
  } catch {
    try {
      fs.closeSync(fs.openSync(file, 'a', 0o600));
    } catch {}
  }
}

/** When the clock `file` was last touched, in ms, or undefined when it cannot be read. */
export function lastTouch(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return undefined;
  }
}

/** What a landing's thread says for each step land writes to its clock file (landing-fixes L10, A15). */
export const STEPS = Object.freeze({
  'testing main': 'test run starting: the merge of main into your pilot branch',
  'testing feature': 'test run starting: this feature on your pilot branch',
  waiting: 'waiting for a turn to test: other test runs are using every place',
  turn: 'its turn came: testing now',
});

/** Appends `step`, one of `STEPS`, to the clock `env` names. With none, or one that cannot be written, nothing: a step stops no run. */
export function landingStep(step, env = process.env) {
  if (!env.PILOT_CLOCK) return;
  try {
    fs.appendFileSync(env.PILOT_CLOCK, `${step}\n`, { mode: 0o600 });
  } catch {}
}

/** The whole lines in the clock `file`, one still being written left out; none when it cannot be read. */
export function clockLines(file) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').slice(0, -1);
  } catch {
    return [];
  }
}

/**
 * The shell `command` with its output to `fd`, in `spawnSync`'s shape; no `limitMs`, plain `spawnSync`. Past the limit,
 * `status` is null and `error` is `ETIMEDOUT` with `lateLine`'s message. Throws when the runner itself ended early.
 */
export function limitedRun(command, { cwd, env, fd, limitMs }) {
  const options = { cwd, env, stdio: ['pipe', fd, fd] };
  if (limitMs === undefined) return spawnSync(command, { ...options, shell: true, windowsHide: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-run-'));
  try {
    const ran = spawnSync(process.execPath, [fileURLToPath(import.meta.url), command, String(limitMs), dir], { ...options, windowsHide: true });
    if (ran.error) return ran;
    const file = path.join(dir, 'answer.json');
    if (!fs.existsSync(file)) throw new Error(`the runner of the tests ended early, ${ran.signal ?? `exit ${ran.status}`}; they may still be running`);
    const { error, ...answer } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return error ? { ...answer, error: Object.assign(new Error(error.message), error) } : answer;
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    } catch {} // a leftover folder never replaces the run's outcome
  }
}

/**
 * Stops the tree under `pid`; the answer is '' or what is not known. On Windows `killTree` is silent about a process under
 * a dead root it could not end, so each one listed before the stop has `settleMs` to leave after it, or this throws.
 * That is 30 s, as a busy machine takes over 5: it returns once all are gone, so only one that cannot be stopped costs the wait.
 */
export function stopRun(pid, { platform = hostPlatform(), read = processTable, kill = killTree, alive = isRunning, settleMs = 30_000 } = {}) {
  let table = [];
  let unsure = '';
  try {
    table = read();
  } catch (err) {
    unsure = `, but whether all of it ended is not known (${oneLine(err)})`;
  }
  const tree = new Set([pid]);
  for (const parent of tree) for (const each of table) if (each.ppid === parent) tree.add(each.pid);
  kill(pid, { table });
  if (!isWindows(platform)) return unsure;
  let left = [...tree];
  const until = Date.now() + settleMs;
  while ((left = left.filter((each) => alive(each))).length > 0) {
    if (Date.now() >= until) throw new Error(`still running: ${left.join(', ')}`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  return unsure;
}

const oneLine = (err) => String(err.message).trim().replace(/\s+/g, ' ');

/** Calls `stop` on a run past `limitMs` and says what became of it. */
export function lateLine(limitMs, stop) {
  const late = `ran past its ${limitMs / 60_000} min and`;
  try {
    return `${late} was stopped${stop()}`;
  } catch (err) {
    return `${late} could not be stopped (${oneLine(err)})`;
  }
}

/** The runner process: runs `command` in a shell and writes what became of it to `dir`. */
function runner(command, limitMs, dir) {
  const { PILOT_CLOCK: landing } = process.env;
  const clock = path.join(dir, 'clock');
  let passed = 0;
  const passSteps = () => {
    for (const step of clockLines(clock).slice(passed)) {
      passed += 1;
      if (Object.hasOwn(STEPS, step)) landingStep(step, { PILOT_CLOCK: landing });
    }
  };
  const answer = (status, signal, error) => {
    passSteps();
    fs.writeFileSync(path.join(dir, 'answer.json'), JSON.stringify({ status, signal, error }));
    process.exit();
  };
  touchClock(landing);
  touchClock(clock);
  const started = Date.now();
  const child = spawn(command, { shell: true, env: { ...process.env, PILOT_CLOCK: clock }, stdio: 'inherit', windowsHide: true });
  child.on('error', ({ code, message }) => answer(null, null, { code, message }));
  child.on('exit', (status, signal) => answer(status, signal));
  setInterval(() => {
    touchClock(landing);
    passSteps();
    if (Date.now() - (lastTouch(clock) ?? started) <= limitMs) return;
    // Held until its exit is read, so its pid is still its own.
    answer(null, null, { code: 'ETIMEDOUT', message: lateLine(limitMs, () => stopRun(child.pid)) });
  }, 1000);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runner(process.argv[2], Number(process.argv[3]), process.argv[4]);
