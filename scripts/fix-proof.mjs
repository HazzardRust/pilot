/**
 * The **Fix proof** (red-tip-fix spec 1-4; L2-L7): a slice integrates onto a **Red tip** only when its
 * **Fix claim**, the trailer `Fixes: <check>: <test file>`, is proved by experiment, never by the
 * claim: `<check>` is one of the tip's failed checks (L4), the **Proof test** is a tracked test file
 * at the tip inside the bounds below (L3), it fails at the tip with the tip's dependencies installed
 * (L6), the slice leaves it as the tip has it (L5), and it passes on the merge.
 *
 * The Proof test is a path an agent supplies that then gets executed, so it is bounded before any
 * process starts: posix-relative, normalised, no `..` segment, no leading `-`, `@` or `+`, matching `TEST_GLOB`,
 * within the safe charset (L10), and a regular file tracked at the tip, a file already reviewed onto it.
 * It runs under the Proof command (`proofCommand`: `pilot.fixproof`, else `node --test --`) by argv,
 * no shell (ADR 0110), cwd the worktree.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { FULL_SHA } from '../deck/host-github.mjs';
import { checkLine } from './checks.mjs';
import { TEST_GLOB } from './select-tests.mjs';

const KEY = 'Fixes: ';
/** The four proof forms, the one wording every refusal ends with (gate-tooling spec 5). */
export const ACCEPTED = 'accepted: Fixes: <check>: <test file> (red here, green on merge) | <test file> edited + a Reviewed-by naming it | suite | ci';
/** The red tip's refusal of a slice with no Fix claim: its checks, then what would be taken. */
export const refusalLine = (said) => `${checkLine(said)}; land its fix with --trailer "Fixes: <check>: <proof>"; ${ACCEPTED}`;
/** A proof refused: why, then what would be taken. */
const refused = (why) => ({ ok: false, line: `Fixes: ${why}; ${ACCEPTED}` });
/** The proof forms that name no file: the Suite proof and the CI proof (spec 4, 9; L1). */
const PROOFS = new Set(['suite', 'ci']);
/** A path whose change alters what CI runs: a slice changing one needs a review naming it (spec 4; A3). */
const CI_PATH = /^(?:\.github\/|\.gitlab-ci\.yml$)/;
/** A Proof test still running after this is killed, and a killed run proves nothing: integrate never hangs on one. */
const PROOF_TIMEOUT_MS = 10 * 60_000;
/** The full suite's own bound at the tip: longer than one file's, still never a hang. */
const SUITE_TIMEOUT_MS = 30 * 60_000;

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
 * The one Fix claim among `trailers` as `{ check, file }`, or `{ check, proof }` for `suite` or `ci`,
 * split at the last `": "` (a check name may hold one, a path may not), or null with none. Throws on a `Fixes:` line that is not `<check>: <file>`,
 * or on two: one slice proves one claim.
 */
export function fixClaim(trailers) {
  const lines = trailers.map(String).filter((line) => line.startsWith(KEY));
  if (lines.length === 0) return null;
  if (lines.length > 1) throw new Error(`${lines.length} Fixes trailers; one slice proves one claim; ${ACCEPTED}`);
  const value = lines[0].slice(KEY.length);
  const at = value.lastIndexOf(': ');
  const check = at > 0 ? value.slice(0, at).trim() : '';
  const file = at > 0 ? value.slice(at + 2).trim() : '';
  if (!check || !file) throw new Error(`the Fixes trailer is not "Fixes: <check>: <test file>"; ${ACCEPTED}`);
  // `suite` and `ci` hold no extension, so no test file is ever read as one (L1).
  return PROOFS.has(file) ? { check, proof: file } : { check, file };
}

/** With `pilot.fixproof` set, a spec file is a Proof test too (A2); `TEST_GLOB` itself is unchanged (L3). */
const SPEC_GLOB = '**/*.spec.{js,mjs,cjs,ts,mts,cts}';
/** Every character a Proof test path may hold (L10): it becomes one argv element of a configured command. */
const SAFE_PATH = /^[A-Za-z0-9._/@+-]+$/;
const FILE = '{file}';

/**
 * The Proof command (spec 1; A1, L10): `git config --local --no-includes pilot.fixproof`, split at
 * whitespace with no quoting, configured; unset or empty, `node --test --`. Never a shell: the argv
 * starts unchanged, the Proof test standing for a `{file}` element or appended.
 */
function proofCommand(cwd) {
  const config = spawnSync('git', ['config', '--local', '--no-includes', '--get', 'pilot.fixproof'], { cwd, encoding: 'utf8', windowsHide: true });
  const argv = config.status === 0 ? config.stdout.trim().split(/\s+/).filter(Boolean) : [];
  return argv.length ? { argv, configured: true } : { argv: [process.execPath, '--test', '--'], configured: false };
}

/** Why `file` is outside the Proof test bounds (L3, L10), or null inside them. Checked before any process runs it. */
function outOfBounds(file, configured) {
  if (/[\0\r\n\\]/.test(file) || path.posix.isAbsolute(file) || /^[A-Za-z]:/.test(file)) return `${file} is not a posix-relative path`;
  if (file.split('/').includes('..')) return `${file} has a .. segment`;
  if (path.posix.normalize(file) !== file) return `${file} is not normalised`;
  // A runner may read a leading `-` as an option, `@` as a response file, `+` as a directive.
  if (/^[-@+]/.test(file)) return `${file} starts with ${file[0]}`;
  // `node --test` expands a glob operand and git reads `:` as pathspec magic: one literal file only.
  if (/[*?[\]{}()!]/.test(file) || file.startsWith(':')) return `${file} is not a plain file name`;
  if (!SAFE_PATH.test(file)) return `${file} holds a character outside [A-Za-z0-9._/@+-]`;
  if (!path.posix.matchesGlob(file, TEST_GLOB) && !(configured && path.posix.matchesGlob(file, SPEC_GLOB))) return `${file} is not a test file`;
  return null;
}

/**
 * `argv` with `file` for its `{file}` element, or appended, run in `cwd` by argv with no shell:
 * `{ status }`, its exit code or null when it never exited with one, or `{ unstarted }` naming why
 * the command never started (a missing binary, a Windows `.cmd` shim with no shell; L10).
 */
function runProof(cwd, argv, file) {
  const args = argv.includes(FILE) ? argv.map((arg) => (arg === FILE ? file : arg)) : [...argv, file];
  // Without NODE_TEST_CONTEXT, or a run inside another node --test reports to that parent instead.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const run = spawnSync(args[0], args.slice(1), { cwd, env, stdio: 'ignore', windowsHide: true, timeout: PROOF_TIMEOUT_MS });
  if (run.error && run.error.code !== 'ETIMEDOUT') return { unstarted: `the proof command ${args[0]} did not start (${run.error.code ?? run.error.message})` };
  return { status: run.error || typeof run.status !== 'number' ? null : run.status };
}

/** A git failure's first line, for a refusal. */
const gitWhy = (err) => String(err.stderr?.trim() || err.message).split('\n')[0];

/**
 * The tip run (L3, L4, L6, L9, L11): `{ ok, line }`, never a host write (L4). Every form needs
 * `claim.check` in `said.failed`. A test file: in bounds, a regular file tracked at `said.sha`, and the
 * Proof command on it exits non-zero there. `suite`: `runSuite(cwd)`, the full test command, exits
 * non-zero there, and a `package.json` the slice changes has a Review stand-in among `trailers`. Both run after `install(cwd)` where `package.json` exists and `node_modules` does not;
 * a run killed or never started proves nothing. `ci` (`ciProof`) runs nothing. `line` names why not,
 * or `<file> red at <tip7>`, `suite red at <tip7>`, `ci green at <slice7>`.
 */
export function proveAtTip({ cwd, git, claim, said, install, host, sliceSha, runSuite, trailers = [] }) {
  const tip7 = String(said.sha).slice(0, 7);
  if (!said.failed?.includes(claim.check)) return refused(`${claim.check} is not a failed check at ${tip7}`);
  if (!FULL_SHA.test(said.sha)) return refused(`${said.sha} is not a full sha`);
  if (claim.proof === 'ci') return ciProof({ git, claim, tip: said.sha, host, sliceSha, trailers });
  if (claim.proof === 'suite') {
    // The suite's own command is the experiment: a slice changing it needs a review naming it, before any process (S3-a1).
    const edited = unreviewed({ git, tip: said.sha, sliceSha, trailers, edits: (file) => file === 'package.json' });
    if (edited) return refused(edited);
    const uninstalled = installed(cwd, install);
    if (uninstalled) return refused(uninstalled);
    const status = runSuite(cwd);
    if (typeof status !== 'number') return refused(`the suite did not finish at ${tip7}`);
    if (status === 0) return refused(`suite passes at ${tip7}`);
    return { ok: true, line: `suite red at ${tip7}` };
  }
  const { argv, configured } = proofCommand(cwd);
  const out = outOfBounds(claim.file, configured);
  if (out) return refused(out);
  let entry = '';
  try {
    entry = git(['ls-tree', said.sha, '--', claim.file]);
  } catch {}
  if (!/^100(?:644|755) blob /.test(entry)) return refused(`${claim.file} is not tracked at ${tip7}`);
  // The red must be the tip's own: the file that runs is the file the tip tracks.
  try {
    if (!unchanged(git, [said.sha, '--', claim.file])) return refused(`${claim.file} differs from ${tip7} here`);
  } catch (err) {
    return refused(`git diff failed (${gitWhy(err)})`);
  }
  const uninstalled = installed(cwd, install);
  if (uninstalled) return refused(uninstalled);
  const { status, unstarted } = runProof(cwd, argv, claim.file);
  if (unstarted) return refused(unstarted);
  if (status === null) return refused(`${claim.file} did not finish at ${tip7}`);
  if (status === 0) return refused(`${claim.file} passes at ${tip7}`);
  return { ok: true, line: `${claim.file} red at ${tip7}` };
}

/** `install(cwd)` where `package.json` exists and `node_modules` does not: null, or why it failed. */
function installed(cwd, install) {
  if (!fs.existsSync(path.join(cwd, 'package.json')) || fs.existsSync(path.join(cwd, 'node_modules'))) return null;
  try {
    install(cwd);
    return null;
  } catch (err) {
    return `npm ci failed before the tip run (${err.message})`;
  }
}

/**
 * Why the slice `tip...sliceSha` may not stand as its own proof, or null: the first file it changes
 * that `edits` the experiment and no Review stand-in among `trailers` names (spec 4; S3-a1).
 */
function unreviewed({ git, tip, sliceSha, trailers, edits }) {
  if (typeof sliceSha !== 'string' || !FULL_SHA.test(sliceSha)) return `${sliceSha} is not a full sha`;
  let changed;
  try {
    // `-z`: a name git would quote is printed raw; `--no-renames`: a file moved away still names its old path.
    changed = git(['diff', '--name-only', '--no-renames', '-z', `${tip}...${sliceSha}`, '--']).split('\0').filter(Boolean);
  } catch (err) {
    return `git diff failed (${gitWhy(err)})`;
  }
  const file = changed.find((name) => edits(name) && !reviewStandIn(trailers, name));
  return file ? unreviewedLine(trailers, file) : null;
}

/**
 * The **CI proof** (spec 4; L4, L11): ok when every CI file `tip...sliceSha` changes has a Review
 * stand-in among `trailers`, and the host's checks on `sliceSha` itself, read only, hold `claim.check`
 * and every one of that name passed. Absent, pending or failed is refused naming which.
 */
function ciProof({ git, claim, tip, host, sliceSha, trailers }) {
  // The run this proof trusts is one the slice may have changed: a review names each such file.
  const edited = unreviewed({ git, tip, sliceSha, trailers, edits: (file) => CI_PATH.test(file) });
  if (edited) return refused(edited);
  const slice7 = sliceSha.slice(0, 7);
  if (!host) return refused(`no host to read ${claim.check} at ${slice7}`);
  let checks;
  try {
    checks = host.checks(sliceSha);
    if (!Array.isArray(checks)) throw new Error('an answer that is not a list');
  } catch (err) {
    return refused(`the host did not answer for ${slice7} (${gitWhy(err)})`);
  }
  const outcomes = checks.filter((check) => check?.name === claim.check).map((check) => check.outcome);
  if (outcomes.length === 0) return refused(`${claim.check} has not run at ${slice7}`);
  if (outcomes.includes('fail')) return refused(`${claim.check} failed at ${slice7}`);
  if (!outcomes.every((outcome) => outcome === 'pass')) return refused(`${claim.check} is pending at ${slice7}`);
  return { ok: true, line: `ci green at ${slice7}` };
}

/**
 * `runSuite` as integrate injects it (spec 9; L5, L9): `command`, the repository's full test command,
 * run in `cwd` through the shell as the integrate gate runs it, its exit code, or null when it never
 * exited with one. The command is the repository's own (`testCommand`), never an argument.
 */
export function suiteStatus(cwd, command) {
  if (typeof command !== 'string' || !command) return null;
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const run = spawnSync(command, { cwd, env, shell: true, stdio: 'ignore', windowsHide: true, timeout: SUITE_TIMEOUT_MS });
  return run.error || typeof run.status !== 'number' ? null : run.status;
}

const REVIEWED = 'Reviewed-by: ';

/**
 * The **Review stand-in** (spec 3; L7, A3): the first `Reviewed-by: <reviewer>: <verdict>` line among
 * `trailers` whose verdict holds `file` whole, as one whitespace-separated word once quotes, brackets
 * and trailing punctuation are stripped (never a basename, never a longer path), when no verdict
 * naming it starts `block` (any case): a block vetoes. Null with none. The one agent-asserted step,
 * taken only where no experiment can stand in.
 */
export function reviewStandIn(trailers, file) {
  const naming = namingReviews(trailers, file);
  return naming.length && !naming.some(blocks) ? naming[0] : null;
}

/** The `Reviewed-by: <reviewer>: <verdict>` lines among `trailers` whose verdict names `file` whole. */
function namingReviews(trailers, file) {
  return trailers.map(String).filter((line) => {
    if (!line.startsWith(REVIEWED)) return false;
    const value = line.slice(REVIEWED.length);
    const at = value.indexOf(': ');
    return at > 0 && value.slice(at + 2).split(/\s+/).some((word) => word.replace(/^["'`(<[]+|["'`)>\],;:.!?]+$/g, '') === file);
  });
}

/** Whether a review's verdict starts `block` (any case): a veto. */
const blocks = (line) => /^block/i.test(line.slice(line.indexOf(': ', REVIEWED.length) + 2).trim());

/** The refusal of a slice that changes `file` with no Review stand-in: a naming review that blocks, or none naming it. */
function unreviewedLine(trailers, file) {
  return namingReviews(trailers, file).some(blocks)
    ?`the slice changes ${file} and a "Reviewed-by" naming it blocks`
    : `the slice changes ${file} and no "Reviewed-by: <reviewer>: <verdict>" names it`;
}

/**
 * The merge run (L5): `{ ok, edited }`, or `{ ok: false, line }` naming why not. Ok when the Proof
 * command on the file exits 0 on the merge in hand, which leaves the file as `start` has it (`edited`
 * false), or changes it beside a Review stand-in among `trailers` (spec 3; `edited` true).
 */
export function proveOnMerge({ cwd, git, claim, start, trailers = [] }) {
  let edited;
  try {
    // The working tree against the tip: an edited test runs as the slice has it, so a review names it.
    edited = !unchanged(git, [start, '--', claim.file]);
  } catch (err) {
    return refused(`git diff failed (${gitWhy(err)})`);
  }
  if (edited && !reviewStandIn(trailers, claim.file)) return refused(unreviewedLine(trailers, claim.file));
  const { status, unstarted } = runProof(cwd, proofCommand(cwd).argv, claim.file);
  if (unstarted) return refused(unstarted);
  if (status !== 0) return refused(`${claim.file} is not green on the merge`);
  return { ok: true, edited };
}
