/**
 * The gate1 lineage check (design-docs-only spec 2; L4, ADR 0112), apart from `server.mjs`,
 * which names no `child_process` (deck/test/create.test.mjs): `callTool('deck_post')` calls it
 * before `postItem`.
 */

import path from 'node:path';

import { edgeCaseGaps } from '../scripts/edge-cases.mjs';
import { functionGaps, functionRows } from '../scripts/functions.mjs';
import { gitUnder, isPilotName, pilotBranch, pilotLineage } from '../scripts/pilot-branch.mjs';
import { isPrivate, planRef } from '../scripts/plan-home.mjs';
import { runRef, runRemote, shortRef } from '../scripts/remotes.mjs';
import { ledgerHome, testsFor } from '../scripts/test-ledger.mjs';
import { assumedIds, unverdicted, verdictsOf } from '../scripts/verdicts.mjs';
import { checkGit } from './gate2-base.mjs';
import { picturesOf, saysNoPicture } from './gate2-evidence.mjs';
import { SHA_FIELD } from './items-bounds.mjs';
import { RUN_BASE, repoOf } from './runs.mjs';
import { DeckRefusal } from './store.mjs';

// One 5 s deadline covers every git call S1's `pilotLineage` makes (L4).
const LINEAGE_MS = 5000;

/** `checkGit` in `repo`, as `pilotBranch` and `runRemote` call it. */
function runIn(repo) {
  const read = checkGit(repo);
  return (args) => read(repo, args);
}

/** A gate1's run base: `base` as given, unset the user's pilot branch (L5); one `RUN_BASE` refuses is refused. */
function namedBase(repo, run, base) {
  if (base === undefined) {
    try {
      base = pilotBranch(run);
    } catch (err) {
      throw new DeckRefusal(`a gate1's pilot branch could not be named in ${repo}: ${err.message}`);
    }
  }
  if (typeof base !== 'string' || !RUN_BASE.test(base)) throw new DeckRefusal(`a gate1's run base ${JSON.stringify(base)} is not a branch name`);
  return base;
}

/** The ref `base` is read at: the pilot branch, the user's or the legacy one, on the run remote; any other base on origin (L9). */
const baseRef = (run, base) => (isPilotName(base) ? runRef(runRemote(run), base) : `refs/remotes/origin/${base}`);

/**
 * Refuses a gate1 whose design branch is off pilot's tip or carries copies of pilot's
 * commits (design-docs-only spec 2; L4, L5, L6, A2), read in the item's `repo` as the local
 * refs have it, with no fetch, against the run remote's `pilot` (pilot-fork spec 4). A
 * `repo` that is not a git repository is not checked. Git gets the branch name, a caller's
 * string, as an argument, never through a shell, and the repo's own `core.fsmonitor` is off
 * for every git call. `timeout` is the deadline in ms, injectable for tests. `base` is the run record's base
 * (audit-f14 S2): unset is the user's pilot branch (`pilotBranch`), read, like the legacy `pilot`, off the run remote; any other run base is read as
 * origin's, where L9 puts every run cut from another base, and a base `RUN_BASE` refuses is refused here.
 */
export function assertOnPilotTip(repo, branch, { timeout = LINEAGE_MS, base } = {}) {
  if (typeof repo !== 'string' || !path.isAbsolute(repo) || repoOf(repo) === null || typeof branch !== 'string') return;
  const run = runIn(repo);
  base = namedBase(repo, run, base);
  let lineage;
  try {
    lineage = pilotLineage(repo, branch, { timeout, base: baseRef(run, base) });
  } catch (err) {
    if (err.code === 'ETIMEDOUT') throw new DeckRefusal(`git did not answer on a gate1's branch ${branch} within 5 s; post again`);
    throw new DeckRefusal(`a gate1's branch ${branch} could not be read in ${repo}: ${err.message}`);
  }
  if (lineage.copies === 0 && lineage.tip) return;
  const upstream = shortRef(lineage.upstream);
  if (!('tip' in lineage)) {
    const fix = lineage.upstream.startsWith('refs/heads/') ? 'run pilot base' : `git fetch ${upstream.split('/')[0]} ${base}`;
    throw new DeckRefusal(`a gate1 needs the ${base} base: ${repo} has no ${upstream}; ${fix} and post again`);
  }
  if (lineage.copies > 0) {
    // A merge keeps the copies, so only a rebase drops them.
    const copies = lineage.copies === 1 ? '1 copy' : `${lineage.copies} copies`;
    throw new DeckRefusal(`a gate1's branch ${branch} carries ${copies} of ${base}'s commits; rebase its docs commits onto ${base} (git rebase ${upstream}) and post again`);
  }
  // A merge of the base is on its tip (pilotLineage) and needs no force-push of a pushed branch.
  throw new DeckRefusal(`a gate1's branch ${branch} is not on ${base}'s tip; merge ${upstream} into it (git merge ${upstream}) and post again`);
}

/** A screen's name as the plan and the body are compared by it: no emphasis, one space, any case. */
const screenKey = (name) => name.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * What a gate1's `body` still owes about the functions of its plan (picture-first spec 9; A8): a
 * `Left out: F<n> <function>, <why>` line per function no slice builds, a `Reference:` line per screen listed unless one
 * says `none, <why>` (A5), and a list in place of `No screen:` when the plan has a `surface`.
 */
export function gate1FunctionGaps(markdown, body, surface) {
  const rows = functionRows(markdown);
  if (rows.length === 0) return surface ? ['the plan says "No screen:" and the post says surface: true; list the functions in §2.2, or post surface: false'] : [];
  const told = new Set(body.split('\n').flatMap((line) => /^Left out:\s*(F\d+)\s+[^\s,].*,\s*\S/.exec(line.trim())?.[1] ?? []));
  const pictured = new Set(picturesOf(body).map(({ screen }) => screenKey(screen)));
  const screens = new Map(saysNoPicture(body) ? [] : rows.map(({ screen }) => [screenKey(screen), screen]));
  return [
    ...rows.filter((row) => row.leftOut && !told.has(row.id)).map((row) => `${row.id} is left out and the body does not say so: add a line "Left out: ${row.id} ${row.function}, ${row.leftOut}"`),
    ...[...screens].filter(([key]) => !pictured.has(key)).map(([, screen]) => `the screen ${screen} is in §2.2 and has no picture: add a line "Reference: ${screen}: <file.png>" and attach the file`),
  ];
}

/**
 * Refuses a gate1 whose artefact, read where `planRef` says (the gate's `sha`, or a private plan's
 * `planVersion` in the run store; private-run-files L3) and never from the working file,
 * has an edge-case gap (`edgeCaseGaps`, edge-cases-in-plans spec 2, 4; L4, L9) or a function gap (`functionGaps`,
 * and `gate1FunctionGaps` against the `body` and `surface`; picture-first spec 9), holds an
 * assumed decision (A‹n›) with no verdict, or whose `body` leaves an A‹n› id out
 * (verdict-pass spec 3, 5; L2-L6, A2). Its Verdict lines must equal `record`, the ticket's
 * verdict record, id for id, whoever posts it; an A‹n› with no record is refused
 * (architect-runs-red spec 4; L2, A1). An artefact unreadable there is refused, naming
 * both (L5); one with no A‹n› and no record passes (L6). A `repo` that is not a git repository is not
 * checked, and a `sha` not shaped as one is left to the store's own refusal. Git runs as
 * `cat-file`, which runs no textconv, with no shell and `core.fsmonitor` off, under one
 * deadline of `timeout` ms.
 */
export function assertVerdicts(repo, { sha: given, planVersion, artefact, body, surface } = {}, { record, timeout = LINEAGE_MS } = {}) {
  if (typeof repo !== 'string' || !path.isAbsolute(repo) || repoOf(repo) === null) return;
  // Trimmed as the store trims it, so a padded sha the store accepts is never a way past the check.
  const code = typeof given === 'string' ? given.trim() : given;
  if (typeof code !== 'string' || !SHA_FIELD.shape.test(code) || typeof artefact !== 'string') return;
  let ref;
  try {
    ref = planRef({ repo, plan: { artefact, sha: code, planVersion: typeof planVersion === 'string' ? planVersion.trim() : undefined } });
  } catch (err) {
    throw new DeckRefusal(`a gate1's plan has no place to be read: ${err.message}`);
  }
  const { dir, sha } = ref;
  // How the agent puts a refused plan right: a private one is saved, never committed (L3).
  const [save, unread] = isPrivate(artefact)
    ? [`run pilot plan save ${ref.root} for a new planVersion`, `run pilot plan save ${ref.root} and post the planVersion it prints`]
    : ['commit', 'commit it and post the sha that holds it'];
  let read;
  try {
    read = gitUnder(dir, { timeout })(['cat-file', 'blob', `${sha}:${ref.artefact}`]);
  } catch (err) {
    if (err.code === 'ETIMEDOUT') throw new DeckRefusal(`git did not answer on a gate1's artefact ${artefact} within 5 s; post again`);
    throw new DeckRefusal(`a gate1's artefact ${artefact} could not be read at ${sha} in ${dir}: ${err.message}`);
  }
  if (read.status !== 0) {
    throw new DeckRefusal(`a gate1's artefact ${artefact} could not be read at ${sha} in ${dir}; ${unread}`);
  }
  // The same read holds the plan's edge cases; a re-cut is held to them too (edge-cases-in-plans L4, L9).
  const gaps = edgeCaseGaps(read.stdout);
  if (gaps.length > 0) {
    throw new DeckRefusal(`a gate1's artefact has edge-case gaps at ${sha.slice(0, 7)}: ${gaps.join('; ')}; fix them, ${save}, and post again`);
  }
  const unlisted = functionGaps(read.stdout).map(({ message }) => message);
  if (unlisted.length > 0) {
    throw new DeckRefusal(`a gate1's artefact has function gaps at ${sha.slice(0, 7)}: ${unlisted.join('; ')}; fix them, ${save}, and post again`);
  }
  const text = typeof body === 'string' ? body : '';
  const untold = gate1FunctionGaps(read.stdout, text, surface === true);
  if (untold.length > 0) throw new DeckRefusal(`a gate1 does not show its plan's functions: ${untold.join('; ')}; then post again`);
  const open = unverdicted(read.stdout);
  if (open.length > 0) {
    throw new DeckRefusal(`a gate1's artefact has ${open.join(', ')} with no verdict at ${sha}; add a "Verdict: stands" or "Verdict: overturned: <why>" line to each, ${save}, and post again`);
  }
  const ids = assumedIds(read.stdout);
  if (ids.length > 0 && !record) {
    throw new DeckRefusal(`a gate1's ticket holds no verdict record for ${ids.join(', ')}; the pilot records them with deck_ticket verdicts, then post again`);
  }
  const written = verdictsOf(read.stdout);
  const differ = [...new Set([...ids, ...Object.keys(record ?? {})])].filter((id) => written[id] !== record?.[id]);
  if (differ.length > 0) {
    throw new DeckRefusal(`a gate1's artefact at ${sha} differs from the pilot's verdict record on ${differ.join(', ')}; write the recorded verdicts (pilot verdicts), ${save}, and post again`);
  }
  const missing = ids.filter((id) => !new RegExp(`\\b${id}\\b`).test(text));
  if (missing.length > 0) {
    throw new DeckRefusal(`a gate1's body leaves out ${missing.join(', ')}; name every assumed decision and its verdict in the body and post again`);
  }
}

/**
 * Refuses a gate1 whose `sha`'s tree has no green, complete ledger row (`testsFor`, the exact tree) since `base`'s
 * sha, for the command `pilot test --since` runs there, read off the package.json at `sha`, never the
 * working one, else the repo's own `pilot.test` (red-tip-fix spec 5; L8). It passes a `repo` that is not
 * git, a `sha` not shaped as one (the store refuses it), a sha with no test command, and no ledger
 * (`ledgerHome(home)` null, inside the suite; L9). Git runs with no shell, `core.fsmonitor` off,
 * under one deadline of `timeout` ms; the ledger is only read. Answers the line saying which run it stands on.
 */
export function assertTested(repo, given, { base, home, timeout = LINEAGE_MS } = {}) {
  if (typeof repo !== 'string' || !path.isAbsolute(repo) || repoOf(repo) === null) return;
  const sha = typeof given === 'string' ? given.trim() : given;
  if (typeof sha !== 'string' || !SHA_FIELD.shape.test(sha)) return;
  const ledger = ledgerHome(home);
  if (ledger === null) return;
  const run = runIn(repo);
  base = namedBase(repo, run, base);
  const git = gitUnder(repo, { timeout });
  const out = (args) => {
    const read = git(args);
    if (read.error) throw read.error;
    return read.status === 0 ? read.stdout : null;
  };
  let tree, since, command, upstream;
  try {
    const ref = baseRef(run, base);
    upstream = shortRef(ref);
    tree = out(['rev-parse', '-q', '--verify', '--end-of-options', `${sha}^{tree}`])?.trim();
    since = out(['rev-parse', '-q', '--verify', '--end-of-options', `${ref}^{commit}`])?.trim();
    command = commandAt(out, sha, since);
  } catch (err) {
    if (err.code === 'ETIMEDOUT') throw new DeckRefusal(`git did not answer on a gate1's sha ${sha.slice(0, 7)} within 5 s; post again`);
    throw new DeckRefusal(`a gate1's sha ${sha.slice(0, 7)} could not be read in ${repo}: ${err.message}`);
  }
  // A sha the repo does not hold is refused before a missing test command lets it pass.
  if (!tree) throw new DeckRefusal(`a gate1's sha ${sha.slice(0, 7)} names no commit in ${repo}; post the sha of the design tip`);
  if (command === undefined) return;
  if (!since) throw new DeckRefusal(`a gate1 needs the ${base} base: ${repo} has no ${upstream}; git fetch and post again`);
  const { reused, line } = testsFor({ cwd: repo, tree, since, home: ledger, command });
  if (reused) return line;
  throw new DeckRefusal(`a gate1's sha ${sha.slice(0, 7)} has no green test run of its tree since ${base}; run pilot test --since ${upstream} in the design worktree and post again`);
}

/** `testCommand`'s answer for the tree at `sha`, its package.json read there; else the repo's `pilot.test`; else undefined. */
function commandAt(out, sha, since) {
  const text = out(['cat-file', 'blob', `${sha}:package.json`]);
  if (text !== null) {
    let scripts;
    try {
      scripts = JSON.parse(text).scripts;
    } catch {
      scripts = undefined; // `testCommand` reads an unreadable package.json as one with no scripts: `npm test`.
    }
    return since && typeof scripts?.['test:changed'] === 'string' ? `npm run test:changed -- --since=${since}` : 'npm test';
  }
  return out(['config', '--local', '--no-includes', '--get', 'pilot.test'])?.trim() || undefined;
}
