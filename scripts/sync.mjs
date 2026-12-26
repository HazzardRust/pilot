/**
 * `pilot sync` — brings the default branch's work onto the pilot branch
 * (pilot-branch spec 5; L20). It runs when a ticket is taken and as the first act of
 * `pilot land`:
 *
 *   fetch --prune origin and the run remote; when the run remote's pilot (`runRef`) already
 *   contains origin/<default>, say so and stop; otherwise, in a temporary detached worktree at
 *   that pilot, merge --no-ff origin/<default>, the lockfile's install when there is a package.json, the
 *   repository's test command, and on green push the merge's SHA to the run remote's
 *   refs/heads/<pilot branch> (`pilotBranch`), never forced, or under `pilot.remote none` move the
 *   local one with `git update-ref` from its old tip (pilot-fork spec 4; L1, L3).
 *
 * The caller's checkout and its HEAD are never touched or read: the merge happens in the
 * temporary worktree, which is removed whatever happens, and the only push names
 * that pilot branch, passed through `assertPushable` before the merge and again at the
 * push (spec 4; L4). No rebase. A conflict throws with `exitCode` 3 and the conflicting
 * paths; a red run, a failed install or a failed push throws with `exitCode` 1. Either
 * way nothing is pushed.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { assertPushable, firstLine, holds, namePilotBranch, pilotBranch, remoteDefaultBranch } from './pilot-branch.mjs';
import { runRef, runRemote, shortRef } from './remotes.mjs';
import { gitView, holdsIn, tipOf } from './git-view.mjs';
import { installPackages } from './install-packages.mjs';
import { git as gitAt, NO_TEST, redLine, runTests, testCommand } from './integrate.mjs';
import { landingStep, RUN_LIMIT_MS } from './limited-run.mjs';
import { conflictLine, conflictPaths, mergeResolved } from './merge-generated.mjs';
import { allocateAdr, placeholders } from './adr-allocate.mjs';
import { ownEdits, removeWorktree } from './own-edits.mjs';
import { assertPushClean, MAIN } from './personal.mjs';
import { assertRaised, CAPS_ONLY, capRaise, raisedText, raiseLine } from './raise-caps.mjs';
import { hostFor } from '../deck/host.mjs';

export { removeWorktree };

/** The one ref a sync or a landing writes: the pilot branch `name` (user-pilot-branch L5). */
const targetOf = (name) => `refs/heads/${name}`;

const fail = (reason, exitCode = 1) => Object.assign(new Error(`NOT synced: ${reason}; nothing pushed`), { exitCode, reason });
const short = (sha) => sha.slice(0, 7);

/**
 * Merges the commit `source` (a full SHA) into the run remote's pilot branch as last fetched
 * (the local `pilot` in local mode), and pushes it, or moves the local `pilot` from the tip it
 * merged onto, so a pilot that moved meanwhile is never overwritten: the seam `sync` and `land` share (red-lands-on-pilot L2, L3).
 * `git` is `(args) => string` run in `cwd`; `message` is the merge commit's; `test` the
 * shell command, the merged tree's own (`testCommand`) when empty: selected since `since`
 * (a full sha, pilot's tip before the merge) when given, full when not (land); `label` names the
 * source in `line` and in errors. `keep` is the merge worktree's path, kept on a conflict
 * (red-lands-on-pilot L5); with `reuse` it already holds the merge (`land` checks it), which
 * is tested and pushed instead, and kept when that fails. `push` false (with `keep`) prepares
 * the merge for the press: it is committed and kept in `keep`, with no test, no push and no ADR allocated. Answers `{ sha, merged, line, counts, adr }`, `counts` the run's or null,
 * `adr` what `allocateAdr` answered on a pushed merge (the placeholder renamed, the merge amended) or null, `sha` the pushed commit:
 * `merged` false, and nothing pushed, when `source` is already an ancestor of
 * `origin/pilot`. Throws `exitCode` 3 with `paths` (and `dir`, the kept worktree) on a
 * conflict, with `why` when the resolver could not finish, 1 otherwise, with `pushRejected` when
 * the push itself failed, `log` a red run's log, and `reason` unprefixed; either way nothing is pushed. A stop on generated files only (`mergeResolved`,
 * `side` the writer side, 'theirs' the source) is resolved and goes on; the merged ADR index
 * is regenerated when it differs (clean-landing L1-L3), so `paths` names source files alone.
 * A placeholder ADR in the tested commit is numbered once the suite is green, by `ownEdits` in a clean worktree, so
 * `dir` never holds a number (landing-fixes L3, L4). `afterGreen(dir)`, given for a main-cut run (audit-f14 L7),
 * replaces that allocation there: its `{ from, to }` is `adr`, and the HEAD it leaves is what is pushed.
 * `spent`, how far over each process cap the landing's earlier merges were, lets a run red on the caps alone go on, its
 * cap raised by `ownEdits` too (landing-fixes spec 3; `capRaise`); absent, that run is red as any other. The answer adds
 * `raised`, the caps this merge raised, and `spent` with them counted. A run past `limitMs` is stopped and named, and is
 * never read for its caps (landing-fixes L9).
 */
export function mergeIntoPilot({ cwd = process.cwd(), git = (args) => gitAt(cwd, ...args), source, message, test, label: taken, keep, reuse = false, side = 'theirs', push = true, since, afterGreen, spent, limitMs = RUN_LIMIT_MS }) {
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(String(source))) throw fail(`${JSON.stringify(source)} is not a full commit SHA`);
  let runs;
  let pilotTip;
  let pilot;
  let target;
  let main;
  try {
    pilot = pilotBranch(git);
    target = targetOf(pilot);
    assertPushable(target, { git });
    runs = runRemote(git);
    pilotTip = pilotTipOf(git, runs, pilot);
    main = side === 'ours' ? source : tipOf(git, MAIN); // sync's source is main; read before the worktree's write empties the view
  } catch (err) {
    throw fail(firstLine(err));
  }
  if (holdsIn(git, ['merge-base', '--is-ancestor', source, pilotTip])) {
    return { sha: pilotTip, merged: false, line: `${pilot} already has ${taken}`, counts: null, adr: null, raised: [], spent };
  }

  const dir = keep ?? fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-sync-'));
  let kept = false;
  try {
    if (!reuse) {
      git(['worktree', 'add', '-q', '--detach', dir, pilotTip]);
      let merge;
      try {
        merge = mergeResolved(dir, source, message, { side });
      } catch (err) {
        throw fail(`the merge of ${taken} ${err.stage === 'merge' ? 'stopped' : 'could not be committed'} (${err.message})`);
      }
      const { left, why } = merge;
      if (left.length) {
        kept = keep !== undefined;
        const paths = conflictPaths(left, why);
        const stop = fail(`${taken} conflicts with ${pilot} in ${paths}`, 3);
        // A kept worktree ends the line on the lander that resolves it, as the deck parses it.
        if (kept) stop.message = `NOT synced: ${conflictLine({ head: taken, onto: pilot, paths: [paths], dir })}`;
        throw Object.assign(stop, { paths: left, why }, kept && { dir });
      }
    }
    // A resolution that fails from here on stays where it was made.
    kept = reuse;
    // Read before the install and the tests run code in `dir`: the push is the merge that was tested.
    const sha = gitAt(dir, 'rev-parse', 'HEAD');
    if (!push) {
      // Prepared for the press: the landing reuses it, and tests and pushes it then.
      kept = true;
      return { sha, merged: true, line: `prepared ${pilot} ${short(sha)} (${taken}) in ${dir}`, counts: null, adr: null, raised: [], spent };
    }
    // The feature's placeholder ADR takes its number after the suite; sync's main merge numbers nothing. Read from
    // the tested commit, never the folder, and two are refused before a suite is spent on them.
    let numbered;
    try {
      numbered = side === 'theirs' && placeholders(dir, sha).length > 0;
      // What the lander wrote to resolve a conflict is in no branch any check read (private-run-files L8); under `none` nothing leaves.
      if (runs !== null) assertPushClean(dir, { git, remote: runs, known: [pilotTip, main].filter(Boolean), tips: [sha] });
    } catch (err) {
      throw fail(firstLine(err));
    }
    // Given `since`, the selection since it, in no slot (suite-at-landing L4, L9); absent, the full command.
    const chosen = test ? { command: test, selected: false } : testCommand(dir, { since });
    if (chosen === undefined) throw fail(NO_TEST);
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      try {
        installPackages(dir);
      } catch (err) {
        throw fail(`the install failed (${firstLine(err)})`);
      }
    }
    landingStep(side === 'ours' ? 'testing main' : 'testing feature');
    let run;
    try {
      run = runTests(dir, chosen.command, {
        label: taken, where: side === 'ours' ? 'sync' : 'land', branch: side === 'ours' ? pilot : taken,
        since: test ? 'injected' : chosen.selected ? since : null, slot: !chosen.selected, limitMs,
      });
    } catch (err) {
      throw fail(`the tests could not run (${firstLine(err)})`);
    }
    if (run.late) {
      const reason = `the test run of ${side === 'ours' ? taken.replace(/@\w+$/, '') : taken} ${run.late}; log ${run.log}`;
      throw Object.assign(fail(reason), { message: `NOT synced: ${reason}; ${pilot} not pushed`, log: run.log });
    }
    const raise = run.status === 1 && spent !== undefined ? raiseOf(dir, sha, run.log, spent) : null;
    if (run.status !== 0 && raise === null) throw Object.assign(fail(redLine(taken, run)), { log: run.log });
    if (raise?.refused) throw Object.assign(fail(`${raise.refused}; log ${run.log}`), { log: run.log });
    const raised = raise?.raises ?? [];
    // Green, or red on the caps alone: pilot's own edits, on the tested commit and never in the folder the suite ran in (landing-fixes L3, L4).
    let pushed = sha;
    let adr = null;
    // The caps first: `afterGreen` pushes the feature's number, so nothing after it may refuse.
    const edits = [];
    if (raised.length) edits.push((clean) => raiseCaps(clean, raised, { since: pilotTip, tip: side === 'ours' ? taken : `${taken}@${short(source)}`, counts: run.counts }));
    if (numbered) edits.push(afterGreen ?? ((clean) => allocateAdr(clean, { since: pilotTip })));
    if (edits.length) {
      try {
        const edited = ownEdits({ cwd, sha, edits });
        pushed = edited.sha;
        if (numbered) adr = edited.results.at(-1);
        // The edits' own commit is one the check before the suite did not read: a commit hook may have written in it.
        if (runs !== null) assertPushClean(cwd, { git, remote: runs, known: [sha], tips: [pushed] });
      } catch (err) {
        throw fail(firstLine(err));
      }
    }
    try {
      assertPushable(`${pushed}:${target}`, { git });
    } catch (err) {
      throw fail(firstLine(err));
    }
    // A local pilot checked out in a worktree is not moved under it (git would leave that worktree stale).
    const holder = runs === null && git(['worktree', 'list', '--porcelain']).split('\n\n').find((tree) => tree.split('\n').includes(`branch ${target}`));
    if (holder) throw fail(`${pilot} is checked out in ${holder.split('\n')[0].slice('worktree '.length)}`);
    try {
      if (runs === null) git(['update-ref', target, pushed, pilotTip]);
      else git(['push', '-q', runs, `${pushed}:${target}`]);
    } catch (err) {
      throw Object.assign(fail(`the push failed (${firstLine(err)})`), { pushRejected: true });
    }
    kept = false;
    // The counts, then `; <scope>` when the run printed one, as integrate's line has them (R10).
    const summary = [run.counts, run.scope].filter(Boolean).join('; ');
    const line = `synced ${pilot} ${short(pushed)} (${taken})${summary ? `: ${summary}` : ''}`;
    return { sha: pushed, merged: true, line, counts: run.counts, adr, raised, spent: raise?.spent ?? spent };
  } finally {
    if (!kept) {
      // On its own runner, not the injected one (whose argv a caller may audit for --force),
      // then the view forgets: the worktree list it may hold has lost an entry.
      removeWorktree(cwd, dir);
      git.forget?.();
    }
  }
}

const GATE = 'scripts/gate.mjs';

/** What `capRaise` answers for the red run whose output is `log`, on the caps of the tested commit `sha`, never the folder's; null with no gate there. */
function raiseOf(dir, sha, log, spent) {
  const output = fs.readFileSync(log, 'utf8');
  if (!output.includes(CAPS_ONLY)) return null;
  let gateText;
  try {
    gateText = gitAt(dir, 'show', `${sha}:${GATE}`);
  } catch {
    return null;
  }
  return capRaise(output, gateText, spent);
}

/** Makes `raises` in the clean worktree `dir`, amending its merge, once the edited gate parses and its caps read back (landing-fixes L5). */
function raiseCaps(dir, raises, { since, tip, counts }) {
  const file = path.join(dir, GATE);
  const tests = gitAt(dir, 'diff', '--name-only', '-z', since, 'HEAD').split('\0').filter((name) => /\.test\.[cm]?[jt]s$/.test(name));
  fs.writeFileSync(file, raisedText(fs.readFileSync(file, 'utf8'), raises, { date: new Date().toISOString().slice(0, 10), tip, counts, tests }));
  assertRaised(fs.readFileSync(file, 'utf8'), raises);
  const { status } = spawnSync(process.execPath, ['--check', file], { stdio: 'ignore', windowsHide: true });
  if (status !== 0) throw new Error(`pilot's own edits broke a check: ${GATE} does not parse`);
  gitAt(dir, 'add', '--', GATE);
  gitAt(dir, 'commit', '-q', '--amend', '--no-edit');
}

/** The pilot branch `pilot`'s tip on the run remote as last fetched, or the local one under `none`: read from `git`'s one ref snapshot. */
function pilotTipOf(git, runs, pilot) {
  const ref = runRef(runs, pilot);
  const tip = tipOf(git, ref);
  if (tip === null) throw new Error(`no ${shortRef(ref)} (run pilot base first)`);
  return tip;
}

/**
 * The tree git would make merging `theirs` into `ours`, or null on a conflict. Run in `cwd`, outside the
 * view: it writes objects only, never a ref or HEAD, so no answer the view holds goes stale, and through
 * the view it would count as a write and drop them all.
 */
function mergeTree(cwd, ours, theirs) {
  try {
    return gitAt(cwd, 'merge-tree', '--write-tree', ours, theirs);
  } catch {
    return null;
  }
}

const out = (at, ...args) => spawnSync('git', args, { cwd: at, encoding: 'utf8', windowsHide: true }).stdout?.trim() ?? '';

/** Whether `dir` is a worktree of the repository `cwd` is in: not a link, and its top, since a link or a subdirectory would hand the removal another tree. */
export function isWorktreeOf(cwd, dir) {
  const common = (at) => {
    const found = out(at, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    return found && fs.realpathSync.native(found);
  };
  const ours = common(cwd);
  const top = !fs.lstatSync(dir).isSymbolicLink() && out(dir, 'rev-parse', '--show-toplevel');
  return Boolean(ours && top) && fs.realpathSync.native(top) === fs.realpathSync.native(dir) && common(dir) === ours;
}

/**
 * Re-parents the clean resolution `resolution` in `dir` onto `source` (land-again-kept L4, L6): a commit with its
 * tree but for the paths `source` changed since `from`, which are `source`'s, its message and author, parents
 * (`first`, `source`). The tree is built in an index of its own, so a failure before the last step leaves `dir`
 * untouched; `dir` is moved to the commit last. Answers the commit.
 */
function reparent(dir, resolution, first, from, source) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-reparent-'));
  // Raw output: a `-z` list is split on NUL, never trimmed, so a name's own spaces survive.
  const raw = (args, { input, env } = {}) =>
    execFileSync('git', args, { cwd: dir, input, encoding: 'utf8', env: { ...process.env, GIT_INDEX_FILE: path.join(scratch, 'index'), ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const run = (args, options) => raw(args, options).trim();
  try {
    run(['read-tree', resolution]);
    const paths = raw(['diff', '--no-renames', '--ignore-submodules=none', '--name-only', '-z', from, source, '--']).split('\0').filter(Boolean);
    // `ls-tree`'s own line; `stale` vouched for every path as present at `source`, so a missing one refuses rather than drops.
    const entries = paths.map((name) => {
      const entry = raw(['ls-tree', '-z', source, '--', name]).split('\0').find(Boolean);
      if (!entry) throw new Error(`${name} is not in ${source}`);
      return entry;
    });
    if (entries.length) run(['update-index', '-z', '--index-info'], { input: `${entries.join('\0')}\0` });
    const tree = run(['write-tree']);
    const [name, email, date] = run(['log', '-1', '--format=%an%x00%ae%x00%aI', resolution]).split('\0');
    const body = run(['log', '-1', '--format=%B', resolution]);
    const commit = run(['commit-tree', tree, '-p', first, '-p', source, '-F', '-'], { input: `${body}\n`, env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date } });
    gitAt(dir, 'reset', '-q', '--hard', commit);
    return commit;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Readies the worktree `dir` an earlier conflict kept (red-lands-on-pilot L5). Answers
 * true when it holds a merge onto `pilotTip` to test and push: a committed merge whose first
 * parent is on pilot and whose second holds `source`, merged into `pilotTip` with `message`
 * first when pilot has moved, so pilot's first parents keep every landing; a stop on generated
 * files only there is resolved (`mergeResolved`, `side` the writer side) and goes on. Any other
 * worktree of this repository there is removed and false answered (a resolution of a source that has since moved on included). `refuse(message, exitCode)`
 * makes the error for a refusal: exit 3 for one mid-merge or with changes, exit 1 for anything
 * that is not a worktree of this repository; `conflict(paths, why)` the one for a stop on source files.
 * `stale(from)`, when given, also accepts a chain whose bottom feature commit `from` is stale, that is
 * `source` moved past it by what `stale` allows (land's run record, land-again-kept L4-L6): HEAD is then
 * re-parented onto `source`, its tree, message and author kept, the paths `source` changed since `from`
 * taken from `source`, parents (HEAD^1, `source`). With none (`sync`), such a resolution is removed (L5).
 */
export function resume({ cwd, dir, pilotTip, source, message, side, refuse, conflict, stale }) {
  if (!isWorktreeOf(cwd, dir)) throw refuse(`${dir} exists and is not a worktree of this repository; remove it and try again`);
  if (holds(dir, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']) || out(dir, 'status', '--porcelain', '--untracked-files=all')) throw refuse(`finish and commit the resolution in ${dir}`, 3);
  const below = (a, b) => holds(cwd, ['merge-base', '--is-ancestor', a, b]);
  // The chain's bottom feature commit, when `source` has moved past it by what `stale` allows.
  let from = null;
  // A merge onto pilot of `source`, or of such a merge (a resolution merged again after pilot moved).
  const ofSource = (commit) => {
    const [, p1, p2, more] = out(dir, 'rev-list', '--parents', '-n', '1', commit).split(' ');
    if (!p2 || more || !below(p1, pilotTip)) return false;
    if (p2 === source) return true;
    // A resolution in the chain is no ancestor of `source`, so it is followed down. The first ancestor of `source`
    // ends the chain, a feature merge included: only it can read stale, and nothing below it is tested.
    if (!below(p2, source)) return ofSource(p2);
    if (from === null && stale?.(p2)) from = p2;
    return from === p2;
  };
  let resolution = out(dir, 'rev-parse', 'HEAD');
  const first = out(dir, 'rev-parse', 'HEAD^1');
  if (!ofSource(resolution)) {
    removeWorktree(cwd, dir);
    return false;
  }
  if (from !== null) {
    try {
      resolution = reparent(dir, resolution, first, from, source);
    } catch (err) {
      throw refuse(`the resolution ${resolution} in ${dir} could not be moved onto ${source} (${firstLine(err)}); it is kept`);
    }
  }
  if (first === pilotTip) return true;
  // Read before the merge, so a failure to read it never replaces the merge's own refusal.
  const pilot = pilotBranch((args) => gitAt(cwd, ...args));
  gitAt(dir, 'checkout', '-q', '--detach', pilotTip);
  let merge;
  try {
    merge = mergeResolved(dir, resolution, message, { side });
  } catch (err) {
    throw refuse(`the merge of the resolution ${resolution} in ${dir} ${err.stage === 'merge' ? 'stopped' : 'could not be committed'} (${err.message}); ${pilot} not pushed`);
  }
  if (merge.left.length) throw conflict(merge.left, merge.why);
  return true;
}

/**
 * Merges origin's default branch into the run remote's pilot branch and pushes it (or moves
 * the local one), through `mergeIntoPilot`, its tests selected since pilot's tip. `git` is `(args) => string` run in `cwd`, throwing
 * with git's exit code as `status`. A conflict keeps `keep` (`<checkout>-sync` by default) for
 * the lander, and a later sync resumes the merge committed there. Answers `{ sha, merged, line }`:
 * `sha` is the pilot branch's tip afterwards, `merged` whether a merge was pushed. `fetched` true when
 * the caller fetched origin and the run remote on this view (a landing): no second fetch. Main already an
 * ancestor of pilot answers `already has` before the checkout is read (land-pulls-main A5). A merge red on the process
 * caps alone raises them (landing-fixes A9), its raises in `raised` and what they spent of a landing's limit in `spent`.
 */
export function sync({ cwd = process.cwd(), git = (args) => gitAt(cwd, ...args), test, keep, fetched = false } = {}) {
  let fallback;
  let mainTip;
  let runs;
  let pilotTip;
  let checkout;
  let pilotTree;
  let pilot;
  let label;
  try {
    pilot = pilotBranch(git);
    runs = runRemote(git);
    if (!fetched) {
      // --prune: a pilot branch deleted on origin must not survive as a stale tracking ref.
      git(['fetch', '-q', '--prune', 'origin']);
      if (runs !== null && runs !== 'origin') git(['fetch', '-q', '--prune', runs]);
    }
    fallback = remoteDefaultBranch(git);
    // Both tips from the one snapshot taken after the fetches.
    mainTip = tipOf(git, `refs/remotes/origin/${fallback}`);
    if (mainTip === null) throw new Error(`no origin/${fallback}`);
    pilotTip = pilotTipOf(git, runs, pilot);
    label = `${fallback}@${short(mainTip)}`;
    // Contained: nothing to read, merge, test or push.
    if (holdsIn(git, ['merge-base', '--is-ancestor', mainTip, pilotTip])) return { sha: pilotTip, merged: false, line: `${pilot} already has ${label}` };
    // The main checkout is the parent of the common git dir; `worktree list` is land's to count.
    // One rev-parse answers it and pilot's tree, a line each.
    [checkout, pilotTree] = git(['rev-parse', '--path-format=absolute', '--git-common-dir', `${pilotTip}^{tree}`]).split('\n');
    checkout = path.dirname(checkout);
  } catch (err) {
    throw fail(firstLine(err));
  }
  keep ??= `${checkout}-sync`;
  const message = `Merge ${fallback} into ${pilot}`;
  const stop = (reason, exitCode) => Object.assign(new Error(`NOT synced: ${reason}`), { exitCode });
  const conflict = (paths, why) => stop(conflictLine({ head: label, onto: pilot, paths: [conflictPaths(paths, why)], dir: keep }), 3);
  // Main's merge changes no file (it holds only pilot's work, by merge or squash): nothing to push or test.
  if (mergeTree(cwd, pilotTip, mainTip) === pilotTree) {
    return { sha: pilotTip, merged: false, line: `${pilot} already has ${label}` };
  }
  const reuse = fs.existsSync(keep) && resume({ cwd, dir: keep, pilotTip, source: mainTip, message, side: 'ours', refuse: stop, conflict });
  // Pilot writes the run records it carries; the default branch holds older copies (clean-landing L3).
  return mergeIntoPilot({ cwd, git, source: mainTip, message, test, label, keep, reuse, side: 'ours', since: pilotTip, spent: { spawns: 0, git: 0 } });
}

/** `pilot sync`, no arguments: exit 0 synced or nothing new, 1 red or failed, 3 a conflict. */
export function main(argv) {
  if (argv.length) {
    process.stderr.write('usage: pilot sync\n');
    return 1;
  }
  try {
    // One view for the whole command: each read asked once between writes (land-batching L2-L4).
    const cwd = process.cwd();
    const git = gitView(cwd);
    let unchosen = '';
    // Chosen only when a name must be derived, so an env or stored name costs no host read (land-batching spec 4).
    // Only `login` is given: namePilotBranch reads nothing else off the host.
    const host = {
      login: () => {
        let chosen;
        try {
          chosen = hostFor(cwd, { git });
        } catch (err) {
          // A host that cannot be chosen derives no name: a stored or env name still syncs, and a failure names it.
          unchosen = ` (no host: ${firstLine(err)})`;
          return null;
        }
        return chosen ? chosen.login() : null;
      },
    };
    // The one entry point here holding a host: it names (and on a first run stores) the pilot branch (L5).
    try {
      namePilotBranch({ git, host });
    } catch (err) {
      throw fail(`${firstLine(err)}${unchosen}`);
    }
    const { line, raised = [] } = sync({ cwd, git });
    process.stdout.write(`${[line, ...raised.map(raiseLine)].join('\n')}\n`);
    return 0;
  } catch (err) {
    process.stdout.write(`${err.message}\n`);
    return err.exitCode ?? 1;
  }
}
