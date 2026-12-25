/**
 * The passes of a self-right that run git or ask the host (self-right spec 6, 11; L2, L5, L6): `freshTree` readies the
 * second reader's worktree, `settle` is one pass at landing the fix, one read of CI and what it allows, and `clearRight`
 * is the last, after any end. `main` runs the one that is due and records its answer. The deck's tick runs this file by path, never through `pilot self-right`, so no agent's
 * command reaches it, and runs it again while the answer is `waiting`: nothing here waits for CI.
 *
 * A pilot-branch fix goes up as a draft PR from `fix/self-right-<id>`, so CI judges the exact commit, then through
 * `mergeIntoPilot`. A feature-branch fix goes to `feat/<slug>` itself, whose own PR runs CI. No push is forced, and only
 * green checks on the fix's own sha land it: no host, no CI and an unread answer never do.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { hostFor } from '../deck/host.mjs';
import { eventsOf, isRightBranch, needsPass, noteRight, rightsOf } from '../deck/rights.mjs';
import { repoOf, sameRepo } from '../deck/runs.mjs';
import { storeDir } from '../deck/store-dir.mjs';
import { checksAt } from './checks.mjs';
import { takeSlot } from './gate-slots.mjs';
import { gitView, holdsIn, tipOf } from './git-view.mjs';
import { assertPushClean, MAIN } from './personal.mjs';
import { assertPushable, firstLine, git as gitAt, isPilotName, pilotBranch } from './pilot-branch.mjs';
import { remoteOf, runRef, runRemote } from './remotes.mjs';
import { barOf } from './self-right-bar.mjs';
import { mergeIntoPilot, removeWorktree } from './sync.mjs';

/** Rounds of a fix that may be red before the right ends (E8). */
const TRIES = 3;
/** How long a fix may wait for its fresh tree, from its `done`, or for its checks, from the reader's pass, before the right ends as a case. */
const WAIT_HOURS = 6;
/** How much of a red run's log the next round is given: its end, where a log says what failed. */
const MAX_LOG_CHARS = 20_000;

const fixBranch = (id) => `fix/self-right-${id}`;
const say = (line) => process.stderr.write(`${line}\n`);

/** The one ref a landing of `right` may write: its own branch, while that is the pilot branch or a `feat/<slug>` and not the default one. */
export function target({ repo, cause: { branch } }, { git = gitView(repo) } = {}) {
  const ref = `refs/heads/${branch}`;
  assertPushable(ref, { git });
  if (!isRightBranch(branch) || (isPilotName(branch) && branch !== pilotBranch(git))) {
    throw new Error(`refusing to land on ${JSON.stringify(branch)}: it is neither the pilot branch nor a feat/<slug>`);
  }
  return { ref };
}

/** A red `check`: another round, or the end after `TRIES`. */
const redOf = ({ round }, check, log) => (round >= TRIES ? { type: 'spent', check } : { type: 'red', check, log: log.slice(-MAX_LOG_CHARS) });

/** The failed `check`'s log at `sha`; a host that cannot give one costs the next agent the log, never the round. */
function logOf(host, sha, check) {
  try {
    const { runId, timedOut } = host.checks(sha).find(({ name, outcome }) => name === check && outcome === 'fail');
    return [host.failedLog(runId), timedOut].filter(Boolean).join('\n');
  } catch (err) {
    say(`the log of ${check} could not be read: ${firstLine(err)}`);
    return 'Its log could not be read.';
  }
}

/** Whether a check ran and passed: one skipped, as a workflow skips a draft's, judged nothing. */
const isPassed = ({ outcome, skipped }) => outcome === 'pass' && !skipped;

/** `host` with no failed check that was only cancelled: gone where a check of its name passed, else still to come. */
const uncancelled = (host) => host && {
  ...host,
  checks: (sha) => {
    const checks = host.checks(sha);
    const passed = new Set(checks.filter(isPassed).map(({ name }) => name));
    return checks.filter(({ cancelled, name }) => !cancelled || !passed.has(name)).map((check) => (check.cancelled ? { ...check, outcome: 'pending' } : check));
  },
};

/** What CI says of the fix's own commit: green is `landed`, which a pilot-branch fix has yet to earn by its merge. */
function judged(right, given) {
  const { head: sha } = right;
  const host = uncancelled(given);
  const { state, failed: [check], why } = checksAt({ host, sha });
  if (state === 'green' && host.checks(sha).some(isPassed)) return { type: 'landed', sha };
  if (state === 'red') return redOf(right, check, logOf(host, sha, check));
  if (why !== undefined) throw new Error(`checks ${state} at ${sha.slice(0, 7)}: ${why}`);
  return { type: 'waiting' };
}

/** A fix of a feature branch: pushed while the branch holds nothing but the fix's own commits past its base. */
function settleFeature(right, { git, host, ref, remote, tip }) {
  const { head, cause: { base } } = right;
  if (tip === head) return judged(right, host);
  const holds = (older, newer) => holdsIn(git, ['merge-base', '--is-ancestor', older, newer]);
  if (!holds(base, tip) || !holds(tip, head)) return { type: 'moved', to: tip };
  try {
    git(['push', '-q', remote, `${head}:${ref}`]);
  } catch (err) {
    throw new Error(`the push to ${ref} was refused: ${firstLine(err)}`);
  }
  return { type: 'waiting' };
}

/** A fix of the pilot branch: its own branch and draft PR, its checks, then the tested merge. */
function settlePilot(right, { git, host, remote, tip }) {
  const { id, repo, head, cause: { branch } } = right;
  // An earlier pass pushed the merge and ended before it said so.
  if (holdsIn(git, ['merge-base', '--is-ancestor', head, tip])) return { type: 'landed', sha: head };
  const fix = fixBranch(id);
  if (tipOf(git, runRef(remote, fix)) !== head) git(['push', '-q', remote, `${head}:refs/heads/${fix}`]);
  if (host !== null && host.reviews({ head: fix, base: branch, state: 'all' }).length === 0) {
    host.open({ base: branch, head: fix, draft: true, title: `Self-right ${id}: a fix for ${branch}`, body: `The deck opened this so CI judges the fix. Green, it lands on \`${branch}\` by itself and this closes. Nothing here needs you.` });
  }
  const ci = judged(right, host);
  if (ci.type !== 'landed') return ci;
  try {
    return { type: 'landed', sha: mergeIntoPilot({ cwd: repo, git, source: head, message: `Merge ${fix} into ${branch}`, label: fix, since: tip }).sha };
  } catch (err) {
    if (err.log !== undefined) return redOf(right, `the tests on the merge into ${branch}`, fs.readFileSync(err.log, 'utf8'));
    if (err.paths !== undefined) return { type: 'moved', to: tip };
    throw err;
  }
}

/** One pass at landing `right`'s fix: one read of CI, and one push of any one branch at most. */
export function settle(right, { git, host }) {
  const { branch, base } = right.cause;
  const { ref } = target(right, { git });
  // Measured again: a save that ran beside `done` may have moved the head after it.
  const bar = barOf((...args) => git(args), base, right.head);
  if (!bar.ok) return { type: 'over', why: bar.why };
  const remote = remoteOf(runRemote(git), branch);
  if (remote === null) throw new Error(`${branch} is on no remote, so no CI can judge a fix to it`);
  git(['fetch', '-q', remote, `+${ref}:${runRef(remote, branch)}`]);
  const seams = { git, host, ref, remote, tip: tipOf(git, runRef(remote, branch)) };
  assertPushClean(right.repo, { git, remote, known: [runRef(remote, branch), MAIN], tips: [right.head] }); // before either push (private-run-files L8)
  return isPilotName(branch) ? settlePilot(right, seams) : settleFeature(right, seams);
}

/** `right`'s worktree made again at its head, for the second reader: what the fixer left or wrote after `done` is gone. */
function freshTree({ id, repo, worktree, head }, git) {
  if (!removeWorktree(repo, worktree)) throw new Error(`${worktree} could not be removed`);
  git(['worktree', 'add', '-q', '-B', fixBranch(id), worktree, head]);
  return { type: 'fresh', head };
}

/**
 * Drop what an ended right no longer needs: its remote fix branch and its worktree, and its local branch where it landed,
 * since that holds the only copy of any other fix. Unsaved changes keep their worktree. What will not go is said, and left.
 */
export function clearRight({ id, repo, worktree, cause: { branch } }, git) {
  const fix = fixBranch(id);
  const tidy = (step) => {
    try {
      step();
    } catch (err) {
      say(`${fix} was not cleared: ${firstLine(err)}`);
    }
  };
  tidy(() => {
    const remote = isPilotName(branch) ? runRemote(git) : null;
    if (remote !== null && git(['ls-remote', remote, `refs/heads/${fix}`]) !== '') git(['push', '-q', remote, '--delete', `refs/heads/${fix}`]);
  });
  tidy(() => {
    // A `.git` file the agent rewrote would have git answer for another repository.
    const isKept = fs.existsSync(worktree) && (!sameRepo(repoOf(worktree), repo) || gitAt(worktree, 'status', '--porcelain', '--untracked-files=all') !== '');
    if (isKept) say(`${worktree} holds unsaved changes, so it is kept`);
    else if (!removeWorktree(repo, worktree)) say(`${worktree} could not be removed`);
  });
  if (eventsOf(id).some(({ type }) => type === 'landed')) tidy(() => git(['branch', '-q', '-D', fix]));
}

/** The one pass the right `id` needs: its answer appended to the right's log. `now` (ms), `host` and `view` are the tests' seams. */
export function main([id], { host, now = Date.now, view = gitView } = {}) {
  const due = () => rightsOf().find((right) => right.id === id && needsPass(right));
  if (due() === undefined) return;
  // A pass the deck started before a restart may still run: it throws here, naming the holder, and the next tick asks again.
  const { release } = takeSlot({ dir: path.join(storeDir(), 'rights', id, 'landing'), slots: 1, cwd: process.cwd(), env: {}, wait: 0 });
  try {
    const right = due();
    if (right === undefined) return;
    const git = view(right.repo);
    if (right.state === 'ended') {
      clearRight(right, git);
      noteRight(id, { type: 'cleared' });
      return;
    }
    const isReading = right.state === 'reading';
    let said = { type: 'waiting' };
    let met; // what stopped this pass, which a wait that runs out names
    try {
      said = isReading ? freshTree(right, git) : settle(right, { git, host: host === undefined ? hostFor(right.repo, { git }) : host });
    } catch (err) {
      met = firstLine(err);
      say(met);
    }
    if (said.type === 'waiting') {
      if (now() - Date.parse(right.movedAt) < WAIT_HOURS * 3_600_000) return;
      const lacked = isReading ? 'fresh worktree for' : met === undefined ? 'green CI on' : 'landing of';
      const why = `no ${lacked} its fix ${right.head.slice(0, 7)} after ${WAIT_HOURS} hours${met === undefined ? '' : `: ${met}`}`;
      noteRight(id, { type: 'stopped', why, case: why });
      return;
    }
    if (said.type !== 'landed') {
      noteRight(id, said);
      return;
    }
    noteRight(id, { ...said, change: git(['log', '-1', '--format=%s', right.head]) });
  } finally {
    release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    say(firstLine(err));
    process.exitCode = 1;
  }
}
