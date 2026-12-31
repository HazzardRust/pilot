/**
 * `pilot land` — puts the finished feature on the pilot branch (pilot-branch spec 2, 4,
 * 6; red-lands-on-pilot spec 1, 3, 4; L2, L7). Run in the `feat/<slug>` worktree:
 *
 *   refuse unless HEAD is a feat/ branch; fast-forward to origin/feat/<slug> (`catchUp`);
 *   merge origin's default branch into pilot first when pilot lacks it (`mainStep`, through `sync`);
 *   push feat/<slug> to origin, never
 *   forced; move its own PR onto pilot (`retargetOwn`); merge its tip into pilot with `mergeIntoPilot` (a temporary worktree at the run
 *   remote's pilot, `Merge feat/<slug> into pilot`, the tests, a push never forced, or the
 *   local pilot moved under `none`; pilot-fork spec 4, L1, L3). When pilot moved meanwhile,
 *   fetch and merge again once; still moving, stop and ask. Landed, delete the run's merged
 *   design/fix/qa branches on the run remote (`deleteRunBranches`), then clear the run's
 *   merged-clean worktrees from the main checkout (`clear`), except feat/<slug> and qa/<slug>,
 *   which stay as `kept concluding` for the agents still working in them.
 *
 * The feature takes pilot in one case, a conflict the lander resolved in the kept worktree: the landing puts that merge
 * on feat/<slug> and stops, and a later landing lands it once the host's checks on it are green (`carryResolution`;
 * honest-checks L4-L6). Pilot grows by merge
 * commits only. No PR is merged: the feature's PR against pilot reads merged from the push
 * and takes the landing comment, never a close, and main gets pilot through the one open PR `pilot → main`
 * (`releasePr`, one-integration-line A1, A5, A6), which the user merges. Every failure
 * throws with `exitCode` 3 for a conflict merging into pilot, 1 otherwise.
 */

import fs from 'node:fs';
import path from 'node:path';

import { hostFor } from '../deck/host.mjs';
import { deleteMerged } from './branches.mjs';
import { checkedTip, ciConfigured, provenTree, runRecordOnly } from './checks.mjs';
import { gitView, holdsIn, tipOf } from './git-view.mjs';
import { assertPushable, firstLine, holds, isPilotBase, namePilotBranch, pilotBranch } from './pilot-branch.mjs';
import { baseOf, chainLanded, commitRecords, git as gitAt, landingMessage } from './integrate.mjs';
import { conflictLine, conflictPaths, keptDir, mainCheckout, sourceConflicts } from './merge-generated.mjs';
import { assertPushClean, MAIN } from './personal.mjs';
import { afterGreen } from './land-adr.mjs';
import { releasePr } from './release.mjs';
import { runRef, runRemote } from './remotes.mjs';
import { runOwns } from './run-names.mjs';
import { isWorktreeOf, mergeIntoPilot, removeWorktree, resume, sync } from './sync.mjs';
import { holderFrom, prune, recordIn, runRecord, WORKTREE_LIST } from './worktrees.mjs';

const fail = (message, exitCode = 1) => Object.assign(new Error(`NOT landed: ${message}`), { exitCode });

/** The run's pilot tip through `tipOf`; a missing ref throws, as the `rev-parse` it replaces did. */
function pilotTip(git, ref) {
  const sha = tipOf(git, ref);
  if (sha === null) throw new Error(`${ref} does not exist`);
  return sha;
}

/** A runner that reads no repository: `pilotBranch` over it answers the env's `PILOT_BRANCH` or throws. */
const NO_REPO = () => {
  throw new Error('no pilot branch passed, and PILOT_BRANCH is unset');
};
/** The name an exported step means when its caller passes none (the pinned suite, L7): the env's only, never a config or a host. */
const envName = () => pilotBranch(NO_REPO);
/** The env's name for a line, or `the pilot branch` when there is none: a line never throws in place of the failure it reports. */
const labelOf = () => {
  try {
    return envName();
  } catch {
    return 'the pilot branch';
  }
};

/** A failed push's reason: git's ` ! [rejected]`, `error:` or `fatal:` line, not its `To <url>`. */
const reason = (err) =>
  String(err.stderr ?? '').split('\n').find((line) => /^\s*!|^(error|fatal):/.test(line))?.trim() ?? firstLine(err);

/**
 * Lands the feature checked out in `cwd` on the run remote's pilot branch (`runRemote`). `git` is
 * `(args) => string` run in `cwd`, `host` the **Host** (`hostFor(cwd)` by default, null at `none`,
 * where nothing is commented or retargeted), `test` the
 * shell command, the repository's own by default. Answers `{ head, sha, retried, already, adr, host,
 * commentFailed?, stillOpen?, retargeted, main, pushSkipped?, featMoved?, deleted, kept, deleteFailed?, cleared, synced }`, whatever the
 * record base (landed-pr-closed spec 1). `sha` is pilot's tip after, `already` that the feature was on it,
 * `synced` the main step's line when it merged main into pilot first (`mainStep`), '' when main was already in,
 * `retargeted` `retargetOwn`'s lines, made before pilot is pushed, then `retarget`'s (none off origin), a chained feature refused first by `chainGuard`,
 * `adr` the `{ from, to }` the landing allocated or null, `featMoved` that the number went onto a main-cut feature on origin,
 * `commentFailed` why `landed on pilot at <sha>` is not on the feature's PR, `stillOpen` the PR numbers
 * that still read open after `wait` ms (30 s by default; `sleep` injected), `main` what
 * `releasePr` answers, `pushSkipped` the push fallback taken (three-lanes spec 17), `deleted`, `kept` and
 * `deleteFailed` what `deleteRunBranches` answers, `cleared` the lines `clear` answers, then
 * `gc`'s (process-gc L14): `() => string[]`, none by default, so only the CLI stops processes.
 * `holder` is `prune`'s (landing-keeps-worktrees L2): none by default, so nothing is held.
 */
export function land({ cwd = process.cwd(), git: run = (args) => gitAt(cwd, ...args), host, test, gc = () => [], holder, remove = removeWorktree, wait, sleep, home, signed } = {}) {
  // One view for the whole landing (land-batching L2): every callee below reads git through it.
  const git = gitView(cwd, { run });
  let head;
  try {
    head = git(['symbolic-ref', '--short', 'HEAD']);
  } catch {
    head = 'a detached HEAD';
  }
  if (!head.startsWith('feat/')) throw fail(`${head} is not a feat/ branch; nothing pushed`);
  try {
    assertPushable(head, { git });
  } catch (err) {
    throw fail(`${firstLine(err)}; nothing pushed`);
  }
  // `pilot.host` read before anything moves: a bad value refuses the landing, naming the key (L2).
  if (host === undefined) {
    try {
      host = hostFor(cwd, { git });
    } catch (err) {
      throw fail(`${firstLine(err)}; nothing pushed`);
    }
  }
  // The pilot branch's name (L5), derived and stored from the host's login when none is set, and never the default branch.
  let name;
  try {
    ({ name } = namePilotBranch({ git, host }));
    assertPushable(name, { git });
  } catch (err) {
    throw fail(`${firstLine(err)}; nothing pushed`);
  }

  const { moved } = catchUp({ cwd, git, head });
  // Said above the landing's line, red or green: the worktree moved either way.
  const caughtUp = moved > 0 ? `caught up ${moved} commits from origin/${head}\n` : '';
  // The main step's line, set once main is merged and pushed: a later failure still says it (land-pulls-main spec 5).
  const step = { synced: '' };
  try {
    const landed = landCaughtUp({ cwd, git, host, test, head, name, wait, sleep, step, home, signed });
    const branches = deleteRunBranches({ git, host, head });
    const cleared = clear({ cwd, git, head, name, holder, remove });
    return { ...landed, ...branches, host, name, caughtUp, cleared: [...cleared, ...collect(gc)] };
  } catch (err) {
    throw Object.assign(err, { caughtUp: `${caughtUp}${step.synced ? `${step.synced}\n` : ''}` });
  }
}

/**
 * Brings the worktree in `cwd` on `head` to `origin/<head>`, fast-forward only (clean-landing
 * L4), so a fix pushed from another worktree is landed, not refused. Answers `{ moved }`, the
 * commits it moved; 0 when origin has no `head` yet, or holds nothing the worktree lacks.
 * Throws, exit 1, on a diverged branch, naming both SHAs, and, when behind, on tracked changes,
 * naming the files, but for the deck's run.json mirror, which is discarded; untracked files are not changes, but an ignored one at a path origin adds
 * is refused by name, since git's fast-forward overwrites it silently. Never a rebase, a merge
 * commit, a reset or a stash.
 */
export function catchUp({ cwd, git, head }) {
  const ask = (args) => {
    try {
      return git(args);
    } catch (err) {
      throw fail(`git ${args[0]} failed (${firstLine(err)}); nothing pushed`);
    }
  };
  ask(['fetch', '-q', '--prune', 'origin']);
  // Null when origin has no `head` yet; a git that cannot answer throws, never reads as absent.
  // The snapshot that answers it answers the landing's pilot too, until the next write (L4).
  const theirs = tipOf(ask, `refs/remotes/origin/${head}`);
  if (!theirs) return { moved: 0 };
  const ours = tipOf(ask, 'HEAD');
  // Level: nothing to count, so no rev-list is spawned.
  if (ours === theirs) return { moved: 0 };
  // Commits only ours holds, then only theirs: a git that cannot answer throws, never reads as diverged.
  const [ahead, moved] = ask(['rev-list', '--left-right', '--count', `${ours}...${theirs}`]).split(/\s+/).map(Number);
  if (moved === 0) return { moved: 0 };
  if (ahead > 0) throw fail(`${head} has diverged from origin/${head} (local ${ours.slice(0, 7)}, origin ${theirs.slice(0, 7)}); nothing pushed`);
  const names = (args) => ask(args).split('\0').filter(Boolean);
  // The deck's mirror of the run record is generated (L3): never a change, discarded before the fast-forward.
  const mirror = runRecord(head.slice('feat/'.length));
  const changed = names(['diff', '-z', '--name-only', 'HEAD']);
  const others = changed.filter((p) => p !== mirror);
  if (others.length) throw fail(`${cwd} has uncommitted changes in ${others.join(', ')}; nothing pushed`);
  const added = names(['diff', '-z', '--no-renames', '--name-only', '--diff-filter=A', 'HEAD', theirs]);
  const ignored = added.length ? names(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--', ...added.map((p) => `:(literal)${p}`)]) : [];
  if (ignored.length) throw fail(`${cwd} has ignored files origin/${head} would overwrite: ${ignored.join(', ')}; nothing pushed`);
  if (others.length < changed.length) ask(['checkout', '-q', 'HEAD', '--', `:(literal)${mirror}`]);
  try {
    git(['merge', '-q', '--ff-only', theirs]);
  } catch (err) {
    throw fail(`the fast-forward of ${cwd} to origin/${head} stopped (${reason(err)}); nothing pushed`);
  }
  return { moved };
}

/**
 * Once landed (pilot-fork spec 6, 8; L4, L5; remote-run-branches L2, L6): deletes every merged branch
 * the run owns (`runOwns`) on the run remote through `deleteMerged`, merged meaning into `feat/<slug>`:
 * `design|fix|qa/<slug>`, `fix|slice|qa/<slug>-<any>` and `design/<slug>-recut`, never `feat/<slug>` nor
 * a branch a longer known run names; under `none` there is no remote to delete on (A2). Answers
 * `{ deleted, kept, deleteFailed? }`. Never throws: the feature is already landed.
 */
function deleteRunBranches({ git, host, head }) {
  const slug = head.slice('feat/'.length);
  const ours = (name, known) => name !== head && runOwns(name, slug, known);
  try {
    // The landing fetched origin itself (`catchUp`) and pushed since (A3): no second fetch.
    return deleteMerged({ git, host, select: ours, into: head, fetched: true });
  } catch (err) {
    return { deleted: err.deleted ?? [], kept: err.kept ?? [], deleteFailed: firstLine(err) };
  }
}

/**
 * The landing's last step (clean-landing L5, L6, L10): leaves the feature worktree for the
 * main checkout, so this process stands in nothing it removes, and prunes the run's worktrees
 * against the run remote's pilot (the local one under `none`), keeping the feature's and QA's. Answers one line per worktree of the run:
 * `removed <path>`, `kept <state> <path>` (`kept concluding` for those two) or `NOT removed <path>: <reason>`. Never throws: a
 * removal that fails is a line, never a failed landing. The land dir a conflict kept (`keptDir`) goes too, `removed <dir>` or `NOT removed <dir>: <why>`, when it exists.
 */
function clear({ cwd, git, head, name, holder, remove }) {
  const run = head.slice('feat/'.length);
  try {
    // The list `prune` reads too, so the view answers it once.
    const checkout = git(WORKTREE_LIST).split('\0')[0].replace(/^worktree /, '');
    const inFeature = path.relative(fs.realpathSync.native(cwd), fs.realpathSync.native(process.cwd()));
    if (inFeature !== '..' && !inFeature.startsWith(`..${path.sep}`) && !path.isAbsolute(inFeature)) process.chdir(checkout);
    const pilot = runRef(runRemote(git), name);
    // A branch in the landed pilot goes with -D: its remote copy, git's other judge, may be deleted already.
    const merged = git(['for-each-ref', '--merged', pilot, '--format=%(refname)', 'refs/heads/']).split('\n').map((ref) => ref.slice('refs/heads/'.length));
    // The landing's push left `pilot` current (A3): prune fetches nothing, and reads its list and pilot's tip through the view.
    const { removed, kept, failed } = prune(checkout, pilot, { run, merged, keep: [`feat/${run}`, `qa/${run}`], holder, git, fetched: true });
    // The land dir a conflict kept is the landing's own tail: gone once the landing is (lander-tail S3).
    const land = keptDir(checkout, head);
    const landLine = removeLand(remove, checkout, land);
    return [
      ...removed.map((p) => `removed ${p}`),
      ...kept.map(({ path: p, state }) => `kept ${state} ${p}`),
      ...failed.map(({ path: p, reason: why }) => `NOT removed ${p}: ${why.split('\n')[0]}`),
      ...landLine,
    ];
  } catch (err) {
    return [`NOT removed the worktrees of ${run}: ${firstLine(err)}`];
  }
}

/** The land dir's line, or none when it is not there; a removal that throws is a line too, never a failed landing. */
function removeLand(remove, checkout, land) {
  try {
    if (!fs.existsSync(land)) return [];
    // Only a worktree of this repository is removed: a plain directory at the name is someone's.
    if (!isWorktreeOf(checkout, land)) return [`NOT removed ${land}: not a worktree of this repository`];
    return [remove(checkout, land) ? `removed ${land}` : `NOT removed ${land}: still there after the removal`];
  } catch (err) {
    return [`NOT removed ${land}: ${firstLine(err)}`];
  }
}

/** `gc`'s lines; a gc that throws is a line, never a failed landing: the feature is landed (L11). */
function collect(gc) {
  try {
    return gc();
  } catch (err) {
    return [`gc failed: ${firstLine(err)}`];
  }
}

/** Where the landing keeps the last merge it carried for `slug`, which a small job's Sign off covers (honest-checks A4). */
const carriedRef = (slug) => `refs/pilot/resolved/${slug}`;

/** Whether a landing of `tip` is what the Sign off on `signed` covers: that commit, the merge the landing carried over it or the tip it carried that onto, or this run's record alone past the first two. */
function isSigned({ git, signed, tip, slug }) {
  if (tip === signed || runRecordOnly(git, signed, tip, slug)) return true;
  const carried = tipOf(git, carriedRef(slug));
  if (carried === null || !holdsIn(git, ['merge-base', '--is-ancestor', signed, carried])) return false;
  // The commit it was carried over passed here too, and is the tip still where that push was refused.
  return tip === carried || tip === git(['rev-parse', `${carried}^1`]) || runRecordOnly(git, carried, tip, slug);
}

/** Whether the kept merge `kept`, or one it was made over, joined pilot and `tip` where git and the generators could not: someone resolved it. Throws when git cannot say. */
function wasResolved(run, kept, tip, pilot) {
  const isBelow = (commit, of) => run(['rev-list', '-n', '1', commit, `^${of}`]) === '';
  for (let at = kept; !isBelow(at, tip) && !isBelow(at, pilot); ) {
    const [, onto, merged] = run(['rev-list', '--parents', '-n', '1', at]).split(' ');
    if (merged === undefined) return false;
    if (sourceConflicts(run, onto, tip).length > 0) return true;
    at = merged;
  }
  return false;
}

/**
 * Puts a conflict's resolution, committed in the kept worktree, on `head` at origin, so the host checks it before it
 * lands (honest-checks spec 5; L4-L6): a commit with the resolution's tree, made ready on today's pilot (`resume`), and
 * the parents (`tip`, pilot's tip), pushed by sha, never forced. Answers `{ sha }`, or null with nothing to carry: no
 * host, pilot on no remote or another than origin's, no resolution kept, a kept merge nobody had to resolve, or no CI
 * configured in it. Throws, exit 1, when git cannot say or the push is refused, the resolution kept; and as `resume` does.
 */
export function carryResolution({ cwd, git, host, head, name, runs, tip }) {
  if (host === null || runs !== 'origin') return null;
  const keep = keptDir(mainCheckout(git), head);
  // What is no worktree of this repository is `resume`'s to refuse, in the landing's own words.
  if (!fs.existsSync(keep) || !isWorktreeOf(cwd, keep)) return null;
  const pilot = pilotTip(git, runRef(runs, name));
  if (holdsIn(git, ['merge-base', '--is-ancestor', tip, pilot])) return null; // landed already
  try {
    const kept = gitAt(keep, 'rev-parse', 'HEAD');
    // Outside the view: `merge-tree` writes objects only, and would count there as a write.
    const run = (args) => gitAt(cwd, ...args);
    if (!wasResolved(run, kept, tip, pilot) || !ciConfigured(run, kept)) return null;
  } catch (err) {
    throw fail(`the merge kept in ${keep} could not be read (${firstLine(err)}); nothing pushed`);
  }
  const slug = head.slice('feat/'.length);
  const isReady = resume({
    cwd, dir: keep, pilotTip: pilot, source: tip, message: landingMessage(head, name), side: 'theirs', refuse: fail,
    conflict: (left, why) => conflict(head, name, left, keep, why), stale: (from) => runRecordOnly(git, from, tip, slug),
  });
  git.forget();
  if (!isReady) return null;
  let sha;
  try {
    sha = git(['commit-tree', gitAt(keep, 'rev-parse', 'HEAD^{tree}'), '-p', tip, '-p', pilot, '-m', `Merge ${name} into ${head}`]);
    assertPushClean(cwd, { git, known: [runRef(runs, name), MAIN], tips: [sha] });
    assertPushable(`${sha}:refs/heads/${head}`, { git });
    // Before the push: a landing that dies after it still finds the commit it carried.
    git(['update-ref', carriedRef(slug), sha]);
  } catch (err) {
    throw fail(`${firstLine(err)}; nothing pushed`);
  }
  try {
    git(['push', '-q', 'origin', `${sha}:refs/heads/${head}`]);
  } catch (err) {
    throw fail(`the push of ${head} failed (${reason(err)}); the resolution is kept in ${keep}`);
  }
  removeWorktree(cwd, keep);
  git.forget();
  return { sha };
}

/** The landing once the worktree is caught up: push the feature, merge it into pilot. `step.synced` takes the main step's line once main is pushed. */
function landCaughtUp({ cwd, git, host, test, head, name, wait, sleep, step, home, signed }) {
  let runs;
  try {
    runs = runRemote(git);
  } catch (err) {
    throw fail(`${firstLine(err)}; nothing pushed`);
  }
  chainGuard({ cwd, runs, git });
  // The caught-up tip's checks, before the record commit or any push (ci-gate L4, A2): red, pending, unread refuse. A tip
  // with none, or still pending, stands on its checked commit's green when only this run's record moved past it (land-again-kept L3).
  const tip = tipOf(git, 'HEAD');
  const slug = head.slice('feat/'.length);
  // A small job's size and review are of the commit that was signed, so nothing later lands on that press (ADR small-jobs).
  if (signed !== undefined && !isSigned({ git, signed, tip, slug })) {
    throw fail(`${head} has moved past ${signed.slice(0, 7)}, the commit that was signed; post a new gate2 for ${tip.slice(0, 7)}; nothing pushed`);
  }
  const isCarried = tipOf(git, carriedRef(slug)) !== null;
  const keep = keptDir(mainCheckout(git), head);
  // After the guard, so nothing unsigned is carried and then taken for signed.
  const carried = carryResolution({ cwd, git, host, head, name, runs, tip });
  if (carried !== null) throw fail(`${head} now holds the resolved merge at ${carried.sha.slice(0, 7)}; it lands once its checks are green`);
  const checks = checkedTip({ host, git, sha: tip, slug });
  if (!checks.ok) throw fail(`${checks.line}; nothing pushed`);
  // The tree green CI proved on the checked commit (cheap-suite spec 5, A2; land-again-kept L7): the merge starts no test when it is that code, and else tests only what differs from it; no proof, the full suite.
  let proof;
  try {
    proof = provenTree({ host, git, sha: checks.sha, base: pilotTip(git, runRef(runs, name)) });
  } catch (err) {
    proof = { tree: null, line: `no ci proof: ${firstLine(err)}` };
  }
  // The whole feature, a slice pushed from a shell no guard reads included, before the main step pushes pilot (private-run-files L8).
  try {
    assertPushClean(cwd, { git, remote: runs ?? 'origin', known: [runRef(runs, name), MAIN] });
  } catch (err) {
    throw fail(`${firstLine(err)}; nothing pushed`);
  }
  // Main into pilot before anything of the feature is pushed, so a refusal here pushes nothing of it (A3).
  const synced = mainStep({ cwd, git, test, name, runs, home });
  step.synced = synced;
  // A record base of the pilot branch, or the legacy pilot it moved from (L8), is a legacy run, and so is a record with no base, or no record: it keeps the release PR (audit-f14 A3).
  // `chainGuard` parsed it already and refuses an unreadable one, so it parses here.
  const recorded = recordIn(cwd, head)?.record.base;
  const legacy = recorded === undefined || isPilotBase(recorded, name);
  // The deck's run record rides in the landing merge (lander L10): committed, not discarded.
  // A record commit is a write made outside the view (L3).
  if (commitRecords(cwd)) {
    git.forget();
    // New since the check above, a commit hook's text included; main may be on pilot by now, so the line speaks of the feature only (landing-fixes spec 16).
    try {
      assertPushClean(cwd, { git, remote: runs ?? 'origin', known: [tip] });
    } catch (err) {
      throw fail(`${firstLine(err)}; ${head} not pushed`);
    }
  }
  const source = tipOf(git, 'HEAD');
  const pushSkipped = pushFeature({ git, head, source, name });
  // Before pilot is pushed, never after (landed-pr-closed L2): the push onto the PR's new base is what GitHub reads as its merge.
  const own = runs === 'origin' && host !== null ? retargetOwn({ host, head, name }) : [];
  const message = landingMessage(head, name);
  // The run remote's pilot as last fetched, or the local pilot under `none`.
  const pilotRef = runRef(runs, name);
  for (let retried = false; ; retried = true) {
    const before = pilotTip(git, pilotRef);
    // A resolution of a feat tip that only this run's record has moved past is kept, re-parented onto `source` (land-again-kept L4).
    const stale = (from) => runRecordOnly(git, from, source, slug);
    const reuse = fs.existsSync(keep) && !holdsIn(git, ['merge-base', '--is-ancestor', source, before]) && resume({ cwd, dir: keep, pilotTip: before, source, message, side: 'theirs', refuse: fail, conflict: (left, why) => conflict(head, name, left, keep, why), stale });
    // A resumed land dir is written outside the view (L3).
    if (fs.existsSync(keep)) git.forget();
    let merge;
    try {
      merge = mergeIntoPilot({ cwd, git, source, message, test, label: head, keep, reuse, proof, home, ...(!legacy && { afterGreen }) });
    } catch (err) {
      if (err.dir) throw conflict(head, name, err.paths, err.dir, err.why);
      const failed = Object.assign(new Error(`NOT landed: ${err.reason ?? err.message}; ${name} not pushed`, { cause: err }), err);
      // Rejected because pilot moved since the fetch: fetch and merge again once. Anything else stops here.
      if (!err.pushRejected || (runs !== null && !holds(cwd, ['fetch', '-q', '--prune', runs]))) throw failed;
      // The fetch, the resume and the merge's own worktree wrote outside the view (L3).
      git.forget();
      if (pilotTip(git, pilotRef) === before) throw failed;
      if (retried) throw fail(`${name} moved again after one retry; ${head} is pushed, ${name} is not: run pilot land again`);
      continue;
    }
    if (isCarried) holdsIn(git, ['update-ref', '-d', carriedRef(slug)]); // Landed: one left behind covers no later Sign off.
    // The merge's worktree, and `afterGreen`'s number on feat, wrote outside the view (L3).
    git.forget();
    // `featMoved`: `afterGreen` pushed the number onto a main-cut feature, so the local feat is behind origin's.
    const landed = { head, sha: merge.sha, synced, retried, already: !merge.merged, adr: merge.adr ?? null, proof: proof.line, tests: merge.tests, ...(pushSkipped && { pushSkipped }), ...(!legacy && merge.adr && { featMoved: true }) };
    // A feature already on pilot comments on nothing (spec 2), nor does one with no host (other-host
    // A1). Landed already: neither a refused comment nor an unreadable PR list reads as a failed landing.
    if (host !== null) {
      try {
        // A PR on pilot, retargeted above or born there, is polled to read merged from the push (A3).
        const stillOpen = comment({ host, head, sha: merge.sha, counts: merge.counts, ...(proof.tree !== null && { proved: proof.line }), already: !merge.merged, name, wait, sleep });
        if (stillOpen.length) landed.stillOpen = stillOpen;
      } catch (err) {
        landed.commentFailed = firstLine(err);
      }
    }
    // Pilot pushed: a chained run's PR based on this feature now shows only its own diff (A6),
    // on the host's origin only, where pilot is.
    const retargeted = [...own, ...(runs === 'origin' && host !== null ? retarget({ host, head, name }) : [])];
    // Only now, pilot pushed, and on an already-landed feature too: main gets pilot through one PR (A1).
    return { ...landed, retargeted, main: releasePr({ git, host, name, already: !merge.merged }) };
  }
}

/**
 * The main step (land-pulls-main A1-A5): merges origin's default branch into the pilot branch `name` through
 * `sync`, on the view `catchUp` fetched (origin; the run remote `runs` is fetched here when it is another),
 * before anything of the feature is pushed. Answers sync's `synced` line when it merged, '' when main was already
 * in. Throws sync's refusal as `NOT landed:`, its exit code kept; a rejected push (pilot moved) asks for the
 * landing again (A4).
 */
function mainStep({ cwd, git, test, name, runs, home }) {
  let step;
  try {
    // `catchUp` fetched origin only: a run remote of its own is fetched once here, so sync reads its pilot fresh.
    if (runs !== null && runs !== 'origin') git(['fetch', '-q', '--prune', runs]);
    step = sync({ cwd, git, test, fetched: true, home });
  } catch (err) {
    if (err.pushRejected) throw fail(`${name} moved during the main step; run pilot land again`);
    const said = err.message.startsWith('NOT synced: ') ? err.message.slice('NOT synced: '.length) : `${firstLine(err)}; nothing pushed`;
    throw Object.assign(new Error(`NOT landed: ${said}`, { cause: err }), { exitCode: err.exitCode ?? 1 });
  }
  return step.merged ? step.line : '';
}

/**
 * Moves each open own-repo PR whose head is `head` and whose base is not the pilot branch `name` onto
 * it, `host.edit(n, { base: name })`, so the pilot push merges it (landed-pr-closed spec 1; L2, A2), and
 * answers one `retarget #<n> to <name>` line each. Never throws: a list or an edit that fails is a
 * `retarget failed` line, and the landing goes on.
 */
export function retargetOwn({ host, head, name }) {
  let moves;
  try {
    moves = host.reviews({ head, state: 'open' })
      .filter((review) => review.head === head && review.crossRepo === false && review.base !== name && Number.isSafeInteger(review.number) && review.number > 0);
  } catch (err) {
    return [`retarget failed: ${firstLine(err)}`];
  }
  return moves
    .map(({ number }) => {
      try {
        host.edit(number, { base: name });
        return `retarget #${number} to ${name}`;
      } catch (err) {
        return `retarget failed for #${number}: ${firstLine(err)}`;
      }
    });
}

/**
 * Refuses, exit 1, a feature built on `feat/<N>` while N has not landed on pilot (pilot-develop-line
 * spec 4b; L6): `baseOf`'s `chained`, read from the run record against the run remote's pilot as
 * last fetched. A record or pilot `baseOf` cannot read refuses too. Never reverts N (A2). `runs`, the run
 * remote the landing already read, is read again when absent; `git` is the landing's view (L2), a new one when absent.
 */
export function chainGuard({ cwd, runs, git = gitView(cwd) }) {
  let base;
  let landed;
  try {
    base = baseOf(cwd, runs, git);
    // The chain outlives N's landing for integrate (audit-f14 L5); the guard's end is still that landing.
    landed = base.chained !== undefined && chainLanded(cwd, base.chained, runs, git);
  } catch (err) {
    throw fail(`${firstLine(err)}; nothing pushed`);
  }
  if (base.chained && !landed) throw fail(`built on ${base.chained}, which has not landed; land it first, or revert it (fix round); nothing pushed`);
}

/**
 * Moves each open feature PR (head `feat/`) based on `head` to the pilot branch `name`, `host.edit(n, { base: name })`
 * (spec 4c; A6), and answers one `retargeted #<n> to <name>` line each; with no `name`, the env's (L7). Never throws:
 * the feature is landed, so a list or an edit that fails, or no name, is a `retarget failed` line.
 */
export function retarget({ host, head, name }) {
  let reviews;
  try {
    name ??= envName();
    reviews = host.reviews({ base: head, state: 'open' });
  } catch (err) {
    return [`retarget failed: ${firstLine(err)}`];
  }
  return reviews
    // A chained feature's PR only: an open slice PR moved to pilot would offer its unreviewed work there.
    .filter((review) => typeof review.head === 'string' && review.head.startsWith('feat/'))
    .map((review) => review.number)
    .filter(Number.isSafeInteger)
    .map((number) => {
      try {
        host.edit(number, { base: name });
        return `retargeted #${number} to ${name}`;
      } catch (err) {
        return `retarget failed for #${number}: ${firstLine(err)}`;
      }
    });
}

/** git's words when origin could not be asked at all, as against a push origin heard and refused. */
const UNREACHABLE = /could not resolve host|unable to access|could not read from remote repository|connection (?:timed out|refused|reset)|operation timed out|the remote end hung up/i;
const unreachable = (err) => {
  const said = `${err.stderr ?? ''}\n${err.message ?? ''}`;
  return UNREACHABLE.test(said) && !/\[(?:remote )?rejected\]/.test(said);
};

/**
 * Pushes `head` to origin, never forced (three-lanes spec 17). A push origin could not be asked
 * for is retried once; still unreachable, it is no failure when origin's `head` as `catchUp` just
 * fetched it is `source` already, and answers the line that says so. Anything else throws, naming the pilot branch
 * `name` (the env's when none is passed, L7) as not pushed.
 */
export function pushFeature({ git, head, source, name }) {
  for (let tried = 0; ; tried += 1) {
    try {
      git(['push', '-q', 'origin', head]);
      return undefined;
    } catch (err) {
      if (!unreachable(err)) throw fail(`the push of ${head} failed (${reason(err)}); ${name ?? labelOf()} not pushed`);
      if (tried === 0) continue;
      const theirs = tipOf(git, `refs/remotes/origin/${head}`);
      if (theirs !== source) throw fail(`the push of ${head} failed twice, origin could not be asked (${reason(err)}); ${name ?? labelOf()} not pushed`);
      // Not git's own words: they name origin's URL, which may carry a credential, on a landing that succeeds.
      return `origin could not be asked for the push; ${head} at ${source.slice(0, 7)} is on origin already`;
    }
  }
}

const conflict = (head, name, paths, dir, why) => fail(conflictLine({ head, onto: name, paths: [conflictPaths(paths, why)], dir }), 3);

/**
 * Puts `landed on <name> at <sha>` (`name` the pilot branch, the env's when none is passed, L7), then `; full suite <counts>` when the feature merge's run
 * printed counts (suite-at-landing L8), or `; <proved>, then <counts>` when the run was the selection since the
 * tree `proved` names (cheap-suite spec 5), on each open or merged PR from this repository whose head
 * is `head`. An open one against `name` is first polled, every `POLL_MS` up to `wait` ms, for
 * GitHub to read it merged from the push (A1); no PR is ever closed. Throws when there is no
 * such PR. `already`, the feature on pilot before this landing, comments on nothing (spec 2).
 * Answers the numbers still reading open after the wait, commented all the same; an open one on any other
 * base is named unpolled, since the push did not merge it.
 */
export function comment({ host, head, sha, counts, proved, already = false, name, wait = 30_000, sleep = pause }) {
  if (already) return [];
  name ??= envName();
  const ours = host.reviews({ head, state: 'all' }).filter((review) => Number.isSafeInteger(review.number) && review.crossRepo === false && (review.state === 'open' || review.state === 'merged'));
  if (!ours.length) throw new Error(`no open or merged PR has head ${head}`);
  const body = `landed on ${name} at ${sha}${counts ? `; ${proved ? `${proved}, then` : 'full suite'} ${counts}` : ''}`;
  const stillOpen = [];
  for (const { number, state, base } of ours) {
    // An open PR off `name` (its base put back by a later sync) was not merged by the push: named, not polled.
    if (state === 'open' && (base !== name || !readsMerged({ host, number, wait, sleep }))) stillOpen.push(number);
    host.comment(number, body);
  }
  return stillOpen;
}

const POLL_MS = 2000;

/** Blocks the thread for `ms`; `comment` is synchronous like the rest of the landing. */
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Whether PR `number` reads MERGED within `wait` ms, asking at least once. */
function readsMerged({ host, number, wait, sleep }) {
  for (let waited = 0; ; waited += POLL_MS) {
    // A read that fails or is unreadable reads as still open: the comment goes all the same.
    try {
      if (host.review(number).state === 'merged') return true;
    } catch {
      return false;
    }
    if (waited >= wait) return false;
    sleep(Math.min(POLL_MS, wait - waited));
  }
}

/**
 * The landing's last line, which the deck's closing report parses (S3): what `releasePr` answered.
 * With no host (`host` null, other-host spec 3) there is no PR to open: pilot is merged into main by hand.
 */
export function mainLine({ number, opened, why, byHand, none, host }) {
  if (number !== null && number !== undefined) return `main gets pilot: #${number}${opened ? ' (opened)' : ''}`;
  if (none) return 'main gets pilot: no open PR';
  if (byHand !== undefined && host === null) return `main gets pilot: merge ${byHand} into main by hand`;
  if (byHand !== undefined) return `main gets pilot: open a PR from ${byHand} to main by hand`;
  return `main gets pilot: unknown (${String(why).slice(0, 200)})`;
}

/** The line before `mainLine` when the release label was refused (S12): its own line, so `mainLine` stays as parsed. */
export function labelLine({ number, labelWhy }) {
  if (number === null || number === undefined || labelWhy === undefined) return '';
  return `release label: ${String(labelWhy).slice(0, 200)}\n`;
}

/** `read` called at most once: every later call answers, or throws, what the first did. */
function once(read) {
  let got;
  return () => {
    if (!got) {
      try {
        got = { table: read() };
      } catch (err) {
        got = { err };
      }
    }
    if (got.err) throw got.err;
    return got.table;
  };
}

/**
 * `pilot land`: exit 0 landed, 1 refused, red or still moving, 3 a conflict. `--signed <sha>`, which the deck passes for a
 * small job, lands that commit or nothing; any other argument is a usage error. No `--test` (clean-landing L12, ADR 0110): the repository's own test command
 * runs. With `read`, the process table is read once, at the first worktree clear asks about,
 * and that table is `gc`'s argument (L4).
 */
export function main(argv, inject = {}) {
  const [flag, signed, ...rest] = argv;
  if (argv.length && (flag !== '--signed' || !/^[0-9a-f]{40,64}$/.test(signed ?? '') || rest.length)) {
    process.stderr.write('usage: pilot land [--signed <sha>]\n');
    return 1;
  }
  // `read`, the process table, is read once and shared by clear's holder and `gc` (L4).
  const table = inject.read && once(inject.read);
  const shared = table ? { holder: holderFrom(table), gc: inject.gc && (() => inject.gc(table)) } : {};
  try {
    const { head, sha, retried, already, adr, featMoved, host, name, main: mainPr, pushSkipped, commentFailed, stillOpen = [], retargeted = [], deleted, kept, deleteFailed, caughtUp, synced, cleared, proof, tests } = land({ ...inject, ...shared, signed });
    const said = already ? `${head} already on ${name}` : `landed ${head} on ${name}`;
    // Above the main line: what the test run trusted (cheap-suite spec 5) when no test line below says it, the comment that failed, then the number the landing allocated (S8).
    const above = `${tests ? '' : `${proof}\n`}${commentFailed === undefined ? '' : `pr comment failed: ${commentFailed}\n`}${stillOpen.map((number) => `feature PR #${number} still reads open\n`).join('')}${adr ? `ADR ${adr.from} is ${adr.to}\n` : ''}${featMoved ? `${head} moved on origin: git pull --ff-only before a fix\n` : ''}`;
    // The deck's row keeps only the output's tail (S8): the branch and clear lines go first, so
    // the SHA stays in it, and the main line last, bounded.
    const branches = [
      ...(deleted.length ? [`deleted: ${deleted.join(', ')}`] : []),
      ...(kept.length ? [`kept: ${kept.map(({ branch, why }) => `${branch} (${why})`).join(', ')}`] : []),
      ...(deleteFailed === undefined ? [] : [`branch deletion failed, some may be gone; check the run remote: ${deleteFailed.slice(0, 200)}`]),
      // Each fallback a landing took says so (three-lanes spec 17).
      ...(pushSkipped === undefined ? [] : [pushSkipped]),
      ...retargeted,
      // Whether the tests ran, and why (landing-fixes spec 18): up here, so the tail keeps the SHA.
      ...(tests ? [tests] : []),
    ];
    process.stdout.write(`${caughtUp}${synced ? `${synced}\n` : ''}${[...branches, ...cleared].map((line) => `${line}\n`).join('')}${said} at ${sha.slice(0, 7)}${retried ? ` (${name} moved; merged again once)` : ''}\n${above}${labelLine(mainPr)}${mainLine({ ...mainPr, host })}\n`);
    return 0;
  } catch (err) {
    process.stdout.write(`${err.caughtUp ?? ''}${err.message}\n`);
    return err.exitCode ?? 1;
  }
}
