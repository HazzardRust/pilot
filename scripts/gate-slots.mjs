/**
 * Gate slots (process-gc spec 5; L8, L15): at most `GATE_SLOTS` gates per user run their
 * suites at once, machine-wide and across repositories. A slot is a lock file
 * `<dir>/slot-<n>.json`, created `wx` as `{ pid, dir, since }` and removed on release. The next
 * gate says once whose slots it waits on, writes a record beside them, sleeps between looks, and takes
 * a freed slot once no live record sorts before its own: a landing's first, then by arrival (test-turns
 * spec 7). A slot or a record whose process is dead is removed. The holder passes `PILOT_GATE_SLOT` to its
 * suite, and a gate that sees it takes no second slot, so `runTests` → `npm test` → the gate
 * holds one.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isLive } from '../deck/liveness.mjs';
import { landingStep, touchClock } from './limited-run.mjs';

export const GATE_SLOTS = 1;

/** A waiter's record, whose name sorts in the order of the turns: a landing's `0` before another's `1`, then the ms it came. */
const WAITER = /^wait-[01]-\d+-\d+\.json$/;

/** How long a waiting gate sleeps between looks at the slots. */
const POLL_MS = 1000;
/** How old an unreadable slot file or a takeover lock must be before it counts as abandoned. */
const STALE_MS = 10_000;

/** How many rounds in a row a lock may answer EPERM or EACCES before it is a fault, not a removal in flight. */
const MAX_REFUSALS = STALE_MS / POLL_MS;

const noop = () => {};

const sleepFor = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const sayOnStderr = (line) => process.stderr.write(`${line}\n`);

/** The holder in `file`: its parsed content, `null` when there is none, `'unreadable'` mid-write or corrupt. */
function holderOf(file) {
  try {
    const holder = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Number.isInteger(holder?.pid) ? holder : 'unreadable';
  } catch (err) {
    return err.code === 'ENOENT' ? null : 'unreadable';
  }
}

const ageOf = (file) => {
  try {
    return Date.now() - fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
};

/** Whether `holder`'s process is still its own: a number given to another program since then is not (test-turns spec 2). */
const holds = ({ pid, since }) => isLive({ pid, startedAt: since });

/** Whether `holder`, read from `file`, is dead, or has been unreadable for `STALE_MS`. */
const isGone = (file, holder, alive) => (holder === 'unreadable' ? ageOf(file) > STALE_MS : holder !== null && !alive(holder));

/** The live waiters' records in `dir`, before `record` when given, in the order of their turns; a dead one's is removed. */
function waitersIn(dir, alive, record) {
  const names = fs.readdirSync(dir).filter((name) => WAITER.test(name) && (record === undefined || name < record)).sort();
  return names.flatMap((name) => {
    const file = path.join(dir, name);
    const holder = holderOf(file);
    if (holder === null) return [];
    if (!isGone(file, holder, alive)) return [{ file, holder }];
    try {
      fs.rmSync(file, { force: true });
    } catch {} // another waiter is removing it: either way it is passed over
    return [];
  });
}

/**
 * Removes `file` when its holder is dead or it has been unreadable for `STALE_MS`. The check
 * and the removal happen under a `mkdir` lock, so two waiters that both saw the dead holder
 * cannot both remove it and the second remove a live holder's fresh file.
 */
function takeOver(file, alive, mkdir, refusals) {
  const lock = `${file}.takeover`;
  try {
    mkdir(lock);
  } catch (err) {
    // On Windows a `mkdir` of a directory another waiter is removing answers EPERM or EACCES, not EEXIST.
    if (!['EEXIST', 'EPERM', 'EACCES'].includes(err.code)) throw err;
    // A removal in flight ends within a round or two; a refusal that outlasts STALE_MS is a fault.
    if (err.code === 'EEXIST') refusals.delete(file);
    else if (refusals.set(file, (refusals.get(file) ?? 0) + 1).get(file) > MAX_REFUSALS) throw err;
    if (ageOf(lock) > STALE_MS) fs.rmSync(lock, { recursive: true, force: true });
    return;
  }
  refusals.delete(file);
  try {
    if (isGone(file, holderOf(file), alive)) fs.rmSync(file, { force: true });
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

/** At most `max` characters of `value` in printable ASCII, so a slot file writes nothing raw to a terminal. */
const printed = (value, max) => String(value).slice(0, max).replace(/[^\x20-\x7e]/g, '?');

/** A holder as one line: its integer pid, its dir, and since when it holds. */
const nameOf = (holder) => (holder === 'unreadable' ? 'an unreadable holder'
  : `pid ${holder.pid} in ${printed(holder.dir, 300)}${holder.since ? ` since ${printed(holder.since, 40)}` : ''}`);

/**
 * Takes a gate slot, waiting for one if every slot is held or another gate waits. Synchronous. With
 * `env.PILOT_GATE_SLOT` set it takes nothing and returns at once (re-entry). The wait is said
 * once as `gate: <label>: <holders>`; past `wait` ms of sleep it throws naming the holders and
 * the files a user may delete, and leaves them alone. Each round of the wait touches the clock `env.PILOT_CLOCK`
 * names, so no limit counts it (landing-fixes L9), and the wait's start, with its holders, and end are steps there (A15).
 * `first`, a landing's, goes before every other waiter, but one that comes to a free slot others already
 * wait for lets the next of them have it, so a landing's second run starves nobody (test-turns A3).
 */
export function takeSlot({
  dir = path.join(os.tmpdir(), 'pilot-gate-slots'),
  slots = GATE_SLOTS,
  cwd,
  env,
  first = false,
  alive = holds,
  sleep = sleepFor,
  say = sayOnStderr,
  mkdir = fs.mkdirSync,
  wait = Infinity,
  label = 'waiting for a turn',
}) {
  // Passed on as inherited: under a selected gate it is `selected`, which a Number() made NaN.
  if (env.PILOT_GATE_SLOT) return { release: noop, slot: env.PILOT_GATE_SLOT, waited: false };
  fs.mkdirSync(dir, { recursive: true });
  const mine = { pid: process.pid, dir: cwd, since: new Date().toISOString() };
  const record = `wait-${first ? 0 : 1}-${Date.now()}-${process.pid}.json`;
  // Never throws: a removal Windows refuses must not lose a turn already taken, so the release tries it again.
  const unqueue = () => {
    try {
      if (queued) fs.rmSync(path.join(dir, record), { force: true });
    } catch {}
  };
  let queued = false;
  let waited = false;
  let slept = 0;
  const refusals = new Map();
  try {
    for (;;) {
      const ahead = waitersIn(dir, alive, queued ? record : undefined);
      const held = [];
      for (let slot = 0; slot < slots; slot++) {
        const file = path.join(dir, `slot-${slot}.json`);
        try {
          if (ahead.length === 0) {
            mine.since = new Date().toISOString(); // since it holds, not since it came
            fs.writeFileSync(file, JSON.stringify(mine), { flag: 'wx' });
            if (waited) landingStep('turn', env);
            return { release: () => (unqueue(), release(file, mine)), slot, waited };
          }
        } catch (err) {
          if (err.code !== 'EEXIST') throw err;
        }
        takeOver(file, alive, mkdir, refusals);
        held.push({ file, holder: holderOf(file) });
      }
      const free = held.some(({ holder }) => holder === null);
      if (free && ahead.length === 0) continue; // a slot freed or was taken over while we looked
      const before = free ? ahead.slice(0, 1) : held;
      const named = before.map(({ holder }) => nameOf(holder)).join(', ');
      if (slept >= wait) throw new Error(`still held after ${Math.round(wait / 1000)} s by ${named}; if no gate holds it, delete ${before.map(({ file }) => file).join(', ')}`);
      if (!waited) {
        say(`gate: ${label}: ${named}`);
        landingStep('waiting', env, named);
        waited = true;
      }
      if (!queued && !(first && free)) {
        fs.writeFileSync(path.join(dir, record), JSON.stringify(mine));
        queued = true;
      }
      slept += POLL_MS;
      touchClock(env.PILOT_CLOCK);
      sleep(POLL_MS);
    }
  } finally {
    unqueue();
  }
}

/** Frees the slot, but only while it is still this holder's: a slot taken over is not ours to remove. */
function release(file, mine) {
  const holder = holderOf(file);
  if (holder && holder !== 'unreadable' && holder.pid === mine.pid && holder.dir === mine.dir && holder.since === mine.since) fs.rmSync(file, { force: true });
}
