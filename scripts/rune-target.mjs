/**
 * The shared Rune build (cheap-suite S3; spec 7, L5, A3): every worktree's gate builds the Rune deck's
 * `cargo test` into one target directory, `%LOCALAPPDATA%\pilot\rune-target`, instead of 13 GB of
 * `deck/rune/target` per worktree. Never under `~/.claude/pilot`, the deck's own store (L5).
 * `boundTarget` keeps it bounded: past `RUNE_TARGET_MAX` fingerprint units it is removed whole, which
 * costs the next gate one cold build (A3), instead of a size walk on every gate.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hostPlatform } from '../hooks/lib/platform.js';
import { takeSlot } from './gate-slots.mjs';

/** A3: about 50 worktree builds' worth of fingerprint units before the shared target is wiped. */
export const RUNE_TARGET_MAX = 400;

/** no-main-cut S8: the longest a gate waits on another's hold of the shared build, past a cold `cargo test`. */
export const RUNE_HOLD_WAIT_MS = 30 * 60_000;

const sleepFor = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const sayOnStderr = (line) => process.stderr.write(`${line}\n`);

/**
 * Holds the shared build `dir` for one gate's Rune step (no-main-cut S8), so two gates never link the same deck
 * exe at once (LNK1104): a one-slot gate-slots lock beside it, `<dir>-lock/slot-0.json`, never inside the dir
 * `boundTarget` wipes. A dead holder is taken over; a live one is said once and waited on for at most `wait` ms,
 * then this throws naming it and leaves its hold alone, for the caller to name and stop on. `{ release }`.
 */
export function holdBuild(dir, { cwd, wait = RUNE_HOLD_WAIT_MS, sleep = sleepFor, say = sayOnStderr, alive } = {}) {
  const lockDir = `${dir}-lock`;
  let slept = 0;
  const bounded = (ms) => {
    if (slept >= wait) {
      let holder;
      try {
        const { pid, dir: where } = JSON.parse(fs.readFileSync(path.join(lockDir, 'slot-0.json'), 'utf8'));
        holder = `pid ${pid} in ${where}`;
      } catch {
        holder = 'an unreadable holder';
      }
      throw new Error(`the shared build was still held after ${Math.round(wait / 1000)} s by ${holder}`);
    }
    slept += ms;
    sleep(ms);
  };
  const said = (line) => say(line.replace('gate: waiting for a slot: ', 'gate: rune deck: waiting for the shared build: '));
  // `env: {}`: the gate's own PILOT_GATE_SLOT is its suite slot, which must not read as this lock already held.
  return takeSlot({ dir: lockDir, slots: 1, cwd, env: {}, sleep: bounded, say: said, ...(alive ? { alive } : {}) });
}

/**
 * The shared target directory: `<LOCALAPPDATA>\pilot\rune-target` on Windows, `<XDG_CACHE_HOME or
 * ~/.cache>/pilot/rune-target` elsewhere. A variable that is unset or relative falls back to the home
 * directory, so the target never resolves against the checkout cargo runs in.
 */
export function runeTargetDir(env, platform = hostPlatform()) {
  const flavour = platform === 'win32' ? path.win32 : path.posix;
  const named = platform === 'win32' ? env.LOCALAPPDATA : env.XDG_CACHE_HOME;
  const base = named && flavour.isAbsolute(named) ? named : flavour.join(os.homedir(), ...(platform === 'win32' ? ['AppData', 'Local'] : ['.cache']));
  return flavour.join(base, 'pilot', 'rune-target');
}

/**
 * Counts the entries of `<dir>/debug/.fingerprint`, one per compiled unit; over `max`, removes `dir`
 * whole first. A missing directory is 0 units. A removal that fails throws, for the caller to name.
 */
export function boundTarget(dir, { max = RUNE_TARGET_MAX } = {}) {
  let units;
  try {
    units = fs.readdirSync(path.join(dir, 'debug', '.fingerprint')).length;
  } catch (err) {
    if (err.code === 'ENOENT') return { wiped: false, units: 0 };
    throw err;
  }
  if (units <= max) return { wiped: false, units };
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  return { wiped: true, units };
}

/**
 * Dates the crate's own sources `now` (`build.rs` and every file under `src/` and `tests/`), so cargo rebuilds
 * the crate from this worktree. Cargo judges a path package fresh by mtime and keys it relative to its
 * workspace, so in the shared target another worktree's later build of it reads as fresh here and its test
 * binary, compiled from that worktree's sources, is what runs. Dependencies stay shared. The count dated; a
 * file that cannot be dated throws, for the caller to name.
 */
export function staleRoot(crate, now = new Date()) {
  const files = [path.join(crate, 'build.rs')];
  for (const dir of ['src', 'tests']) {
    for (const entry of fs.readdirSync(path.join(crate, dir), { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) files.push(path.join(entry.parentPath, entry.name));
    }
  }
  for (const file of files) fs.utimesSync(file, now, now);
  return files.length;
}
