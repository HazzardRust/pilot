/**
 * The **Fix proof** (red-tip-fix spec 1-4; L2-L7): a slice integrates onto a **Red tip** only when its
 * **Fix claim**, the trailer `Fixes: <check>: <test file>`, is proved by experiment, never by the
 * claim: `<check>` is one of the tip's failed checks (L4), the **Proof test** is a tracked test file
 * at the tip inside the bounds below (L3), it fails at the tip with the tip's dependencies installed
 * (L6), the slice leaves it as the tip has it (L5), and it passes on the merge.
 *
 * The Proof test is a path an agent supplies that then gets executed, so it is bounded before any
 * process starts: posix-relative, normalised, no `..` segment, no leading `-`, matching `TEST_GLOB`,
 * and a regular file tracked at the tip, a file already reviewed onto it. It runs as
 * `node --test -- <file>` by argv, no shell (ADR 0110), cwd the worktree.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { FULL_SHA } from '../deck/host-github.mjs';
import { TEST_GLOB } from './select-tests.mjs';

const KEY = 'Fixes: ';
/** A Proof test still running after this is killed, and a killed run proves nothing: integrate never hangs on one. */
const PROOF_TIMEOUT_MS = 10 * 60_000;

/** Whether `git diff --quiet <args>` says the same; a git failure other than a difference throws, naming itself. */
function unchanged(git, args) {
  try {
    git(['diff', '--quiet', ...args]);
    return true;
  } catch (err) {
    if (err.status === 1) return false;
    throw err;
  }
}

/**
 * The one Fix claim among `trailers` as `{ check, file }`, split at the last `": "` (a check name may
 * hold one, a path may not), or null with none. Throws on a `Fixes:` line that is not `<check>: <file>`,
 * or on two: one slice proves one claim.
 */
export function fixClaim(trailers) {
  const lines = trailers.map(String).filter((line) => line.startsWith(KEY));
  if (lines.length === 0) return null;
  if (lines.length > 1) throw new Error(`${lines.length} Fixes trailers; one slice proves one claim`);
  const value = lines[0].slice(KEY.length);
  const at = value.lastIndexOf(': ');
  const check = at > 0 ? value.slice(0, at).trim() : '';
  const file = at > 0 ? value.slice(at + 2).trim() : '';
  if (!check || !file) throw new Error(`the Fixes trailer is not "Fixes: <check>: <test file>"`);
  return { check, file };
}

/** Why `file` is outside the Proof test bounds (L3), or null inside them. Checked before any git or node. */
function outOfBounds(file) {
  if (/[\0\r\n\\]/.test(file) || path.posix.isAbsolute(file) || /^[A-Za-z]:/.test(file)) return `${file} is not a posix-relative path`;
  if (file.split('/').includes('..')) return `${file} has a .. segment`;
  if (path.posix.normalize(file) !== file) return `${file} is not normalised`;
  if (file.startsWith('-')) return `${file} starts with -`;
  // `node --test` expands a glob operand and git reads `:` as pathspec magic: one literal file only.
  if (/[*?[\]{}()!]/.test(file) || file.startsWith(':')) return `${file} is not a plain file name`;
  if (!path.posix.matchesGlob(file, TEST_GLOB)) return `${file} is not a test file`;
  return null;
}

/** `node --test -- <file>` in `cwd`, by argv with no shell: its exit code, or null when it never exited with one. */
function runProof(cwd, file) {
  // Without NODE_TEST_CONTEXT, or a run inside another node --test reports to that parent instead.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const run = spawnSync(process.execPath, ['--test', '--', file], { cwd, env, stdio: 'ignore', windowsHide: true, timeout: PROOF_TIMEOUT_MS });
  return run.error || typeof run.status !== 'number' ? null : run.status;
}

/**
 * The tip run (L3, L4, L6): `{ ok, line }`. Ok when `claim.check` is in `said.failed`, the file is in
 * bounds and a regular file tracked at `said.sha`, and `node --test -- <file>` exits non-zero there,
 * after `install(cwd)` where `package.json` exists and `node_modules` does not. A run killed or never
 * started proves nothing. `line` names why not, or `<file> red at <tip7>`.
 */
export function proveAtTip({ cwd, git, claim, said, install }) {
  const tip7 = String(said.sha).slice(0, 7);
  const no = (why) => ({ ok: false, line: `Fixes: ${why}` });
  if (!said.failed?.includes(claim.check)) return no(`${claim.check} is not a failed check at ${tip7}`);
  const out = outOfBounds(claim.file);
  if (out) return no(out);
  if (!FULL_SHA.test(said.sha)) return no(`${said.sha} is not a full sha`);
  let entry = '';
  try {
    entry = git(['ls-tree', said.sha, '--', claim.file]);
  } catch {}
  if (!/^100(?:644|755) blob /.test(entry)) return no(`${claim.file} is not tracked at ${tip7}`);
  // The red must be the tip's own: the file that runs is the file the tip tracks.
  try {
    if (!unchanged(git, [said.sha, '--', claim.file])) return no(`${claim.file} differs from ${tip7} here`);
  } catch (err) {
    return no(`git diff failed (${String(err.stderr?.trim() || err.message).split('\n')[0]})`);
  }
  if (fs.existsSync(path.join(cwd, 'package.json')) && !fs.existsSync(path.join(cwd, 'node_modules'))) {
    try {
      install(cwd);
    } catch (err) {
      return no(`npm ci failed before the tip run (${err.message})`);
    }
  }
  const status = runProof(cwd, claim.file);
  if (status === null) return no(`${claim.file} did not finish at ${tip7}`);
  if (status === 0) return no(`${claim.file} passes at ${tip7}`);
  return { ok: true, line: `${claim.file} red at ${tip7}` };
}

/**
 * The merge run (L5): `{ ok, line }`. Ok when the merge in hand leaves the file as `start` has it and
 * `node --test -- <file>` exits 0. `line` names why not, or `<file> green on merge`.
 */
export function proveOnMerge({ cwd, git, claim, start }) {
  const no = (why) => ({ ok: false, line: `Fixes: ${why}` });
  try {
    // The working tree against the tip: what the run below executes is the test as the tip has it.
    if (!unchanged(git, [start, '--', claim.file])) return no(`the slice changes ${claim.file}`);
  } catch (err) {
    return no(`git diff failed (${String(err.stderr?.trim() || err.message).split('\n')[0]})`);
  }
  const status = runProof(cwd, claim.file);
  if (status !== 0) return no(`${claim.file} is not green on the merge`);
  return { ok: true, line: `${claim.file} green on merge` };
}
