/**
 * Plan drift (never-stuck spec 13, L2-L4, L10): whether a signed plan still stands on what is on `origin`.
 * `gone` when the plan's sha is no longer on `origin/<plan.branch>`; `moved` when a file one of its slices owns
 * changed on `origin/pilot` since the plan's base; `unchecked` with the reason when git cannot answer, which the
 * caller grants on (L10). Git runs through `execFile`, never a shell, and fetches nothing but `origin`.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { git as gitSync, pilotBranch } from '../scripts/pilot-branch.mjs';
import { isPrivate, planRef } from '../scripts/plan-home.mjs';

const GIT_TIMEOUT_MS = 20_000;
/** A plan's commit sha, as a plan, a re-cut mark and a replan name it. */
export const SHA = /^[0-9a-f]{7,40}$/;
// A branch name git would accept that cannot be read as an option or a range.
const BRANCH = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]+$/;

/** The first backticked path of each bullet under a slice file's `## Files owned` heading. */
export function ownedFiles(sliceText) {
  const lines = String(sliceText).split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+Files owned\s*$/.test(line));
  if (start === -1) return [];
  const files = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    const bullet = /^\s*[-*]\s+[^`]*`([^`]+)`/.exec(line);
    if (bullet) files.push(bullet[1].trim());
  }
  return files;
}

class GitError extends Error {}

/**
 * Git in `repoDir` under one deadline shared by every call: `run(args)` resolves `{ code, stdout }` for exit 0 or 1
 * and throws a GitError otherwise. The repo's `core.fsmonitor`, hooks, `ext::` transport, auto gc and maintenance are
 * off and lazy fetches are barred, so its config runs no command of its own; no prompt can hold a fetch open.
 */
const HARDENED = ['-c', 'core.fsmonitor=false', '-c', `core.hooksPath=${os.devNull}`, '-c', 'protocol.ext.allow=never', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false'];
// The config keys whose value a fetch runs as a command or routes its traffic through.
const RUNS_A_COMMAND = '^(core\\.(sshcommand|gitproxy|askpass|alternaterefscommand)|credential\\..*helper|remote\\..*\\.(uploadpack|proxy|vcs)|http\\..*proxy)$';

function gitIn(repoDir) {
  const until = Date.now() + GIT_TIMEOUT_MS;
  const env = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  return (args) => new Promise((resolve, reject) => {
    const left = until - Date.now();
    if (left <= 0) return reject(new GitError(`git ${args[0]}: timed out after ${GIT_TIMEOUT_MS / 1000} s`));
    execFile('git', [...HARDENED, ...args], { cwd: repoDir, env, timeout: left, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error ? error.code : 0;
      if (code === 0 || code === 1) return resolve({ code, stdout: String(stdout) });
      const why = error.killed ? `timed out after ${GIT_TIMEOUT_MS / 1000} s` : String(stderr).trim().split(/\r?\n/)[0] || error.message;
      reject(new GitError(`git ${args[0]}: ${why}`));
    });
  });
}

/** Every path a slice file of the plan owns, read from the plan's own commit. */
async function ownedAt(git, sha, artefact) {
  const slices = `${path.posix.join(path.posix.dirname(artefact.replaceAll('\\', '/')), 'slices')}/`;
  const listed = await git(['ls-tree', '-z', '--name-only', `${sha}:${slices}`]);
  if (listed.code !== 0) throw new GitError(`git ls-tree: no ${slices} at ${sha}`);
  const owned = new Map();
  for (const name of listed.stdout.split('\0').filter((entry) => entry.endsWith('.md'))) {
    const slice = await git(['show', `${sha}:${slices}${name}`]);
    if (slice.code !== 0) throw new GitError(`git show: ${slices}${name} at ${sha}`);
    for (const file of ownedFiles(slice.stdout)) owned.set(file, [...(owned.get(file) ?? []), name.replace(/\.md$/, '')]);
  }
  return owned;
}

/** Whether `ticket` holds a signed plan no co-pilot was ever granted on (L4), the one whose first grant checks drift. */
export const neverGranted = (ticket) => ticket?.plan !== null && typeof ticket?.plan === 'object' && ticket.plan.grantedAt === undefined;

/**
 * A deck from before `plan.grantedAt` existed (QA-F1) cannot say which plans a co-pilot was granted on, so on a store
 * without `grantsStamped` each unstamped ticket plan reads granted, `'legacy'`, and is never re-cut part-built (L4).
 * In place, at read; the store's next write keeps the stamps and the mark, so a plan signed after reads unstamped.
 */
export function stampLegacyGrants(deck) {
  if (deck.grantsStamped === true) return;
  for (const item of deck.items) if (item?.kind === 'ticket' && neverGranted(item)) item.plan.grantedAt = 'legacy';
  deck.grantsStamped = true;
}

/**
 * The drift of `plan` ({ sha, branch, artefact }) in the git repository `repoDir`, against `origin`. Never throws, and
 * answers within the deadline even when a transport helper git started outlives git's own kill.
 */
export function planDrift(repoDir, plan) {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ state: 'unchecked', reason: `git timed out after ${GIT_TIMEOUT_MS / 1000} s` }), GIT_TIMEOUT_MS + 1000);
    timer.unref();
  });
  return Promise.race([driftOf(repoDir, plan), late]).finally(() => clearTimeout(timer));
}

const SLUG = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/;

/**
 * The paths under `root`, the run's folder, that differ between two plan commits in `repoDir`, sorted, or null when
 * either sha names no commit there or git cannot answer: an unreadable plan is never proven unchanged (L5). Local
 * objects only; nothing is fetched. A private plan's `repoDir` and `root` are `planRef`'s.
 */
export async function planChanges(repoDir, fromSha, toSha, slug, root = `docs/design/${slug}`) {
  if (![fromSha, toSha].every((sha) => typeof sha === 'string' && SHA.test(sha)) || typeof slug !== 'string' || !SLUG.test(slug)) return null;
  const git = gitIn(repoDir);
  try {
    for (const sha of [fromSha, toSha]) if ((await git(['rev-parse', '--verify', '--quiet', `${sha}^{commit}`])).code !== 0) return null;
    const diff = await git(['diff', '-z', '--name-only', '--no-renames', fromSha, toSha, '--', `${root}/`]);
    return diff.code === 0 ? diff.stdout.split('\0').filter(Boolean).sort() : null;
  } catch (error) {
    if (error instanceof GitError) return null;
    throw error;
  }
}

/** `planRef` for the deck's main thread: a private plan's runs git, so it is asked off main (ADR 0298). */
export async function planRefOf(repo, plan) {
  if (!isPrivate(plan.artefact)) return planRef({ repo, plan });
  // Imported here, not above: `off-main.mjs` loads the store, whose core loads this module.
  const { offMain } = await import('./off-main.mjs');
  // By field: a plan off `readDeck()`'s draft is a proxy, which no worker can be sent.
  const { artefact, sha, planVersion } = plan;
  return offMain('../scripts/plan-home.mjs', 'planRef', { repo, plan: { artefact, sha, planVersion } });
}

/** The signed sections of architecture.md (recut-decision A1, overturned): §2 spec, §5 locked decisions, §8 slices. */
export const SIGNED = ['2', '5', '8'];

const SLICES = 'slices/';

/** Git's own name for a file's bytes, so a working file is compared with a saved one and no git reads it. */
const blobId = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

/** The signed files under the run's folder `dir` as they are now, by name: `artefact` and all in `slices/`. */
async function workingFiles(dir, artefact) {
  const files = new Map();
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(dir, file).replaceAll('\\', '/');
    if (entry.isFile() && (name === artefact || name.startsWith(SLICES))) files.set(name, await readFile(file));
  }
  return files;
}

/**
 * What changed in a signed private plan since its `planVersion`, saved or not (private-run-files L7): the signed
 * sections and slice files whose working text differs, `unreadable` with the run's folder when either side cannot be
 * read (E7). An old-style plan answers `same` unread (E18). Never throws; the reason of an `unreadable` is logged.
 */
export async function planEdits(repo, plan) {
  if (!isPrivate(plan?.artefact)) return { state: 'same' };
  let dir = path.posix.dirname(plan.artefact.replaceAll('\\', '/'));
  try {
    const ref = await planRefOf(repo, plan);
    dir = path.join(ref.dir, ref.root);
    const artefact = ref.artefact.slice(ref.root.length + 1);
    const working = await workingFiles(dir, artefact);
    const git = gitIn(ref.dir);
    const listed = await git(['ls-tree', '-r', '-z', `${ref.sha}:${ref.root}`]);
    const signed = new Map(listed.stdout.split('\0').filter(Boolean).map((line) => [line.slice(line.indexOf('\t') + 1), line.split(/\s/, 3)[2]]));
    if (!signed.has(artefact)) throw new GitError(`git ls-tree: no ${artefact} at ${ref.sha}`);
    const differs = [...new Set([...signed.keys(), ...working.keys()])]
      .filter((name) => (name === artefact || name.startsWith(SLICES)) && (!working.has(name) || blobId(working.get(name)) !== signed.get(name)));
    const slices = differs.filter((name) => name !== artefact).map((name) => name.slice(SLICES.length).replace(/\.md$/, ''));
    const parts = slices.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (differs.includes(artefact)) {
      const shown = await git(['show', `${ref.sha}:${ref.artefact}`]);
      const [was, now] = [shown.stdout, working.get(artefact)?.toString('utf8') ?? ''].map(numberedSections);
      // A section missing or headed twice when signed is never proven unchanged once the text differs, as in a replan.
      parts.unshift(...SIGNED.filter((n) => typeof was.get(n) !== 'string' || was.get(n) !== now.get(n)).map((n) => `§${n}`));
    }
    return parts.length > 0 ? { state: 'changed', parts } : { state: 'same' };
  } catch (error) {
    console.error(`[deck] the signed plan in ${dir} cannot be read:`, error?.message ?? error);
    return { state: 'unreadable', dir };
  }
}

/**
 * Each `## <n>.` section of an architecture artefact: its number to its body, the lines up to the next `## ` heading
 * outside a code fence. A number headed twice maps to null, so neither copy is read as the signed one.
 */
export function numberedSections(text) {
  const sections = new Map();
  let body;
  let fenced = false;
  for (const line of String(text).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const isHeading = !fenced && /^##\s/.test(line);
    if (!isHeading) body?.push(line);
    const number = isHeading ? /^##\s+(\d+)\./.exec(line)?.[1] : undefined;
    // A heading ends the section; a new number opens one, a number headed again maps to null.
    if (isHeading) body = number === undefined || sections.has(number) ? undefined : [];
    if (number !== undefined) sections.set(number, body ?? null);
  }
  return new Map([...sections].map(([n, lines]) => [n, lines === null ? null : lines.join('\n').trim()]));
}

/** The text of `file` at commit `sha` in `repoDir`, or null when git cannot show it. Local objects only. */
export async function fileAt(repoDir, sha, file) {
  if (typeof sha !== 'string' || !SHA.test(sha) || typeof file !== 'string') return null;
  try {
    const shown = await gitIn(repoDir)(['show', `${sha}:${file.replaceAll('\\', '/')}`]);
    return shown.code === 0 ? shown.stdout : null;
  } catch (error) {
    if (error instanceof GitError) return null;
    throw error;
  }
}

/** The one line a drift is said in, wherever it is noted: the plan is kept and the ticket stays yellow. */
export function driftLine(drift, why) {
  const what = drift.state === 'gone' ? `plan ${drift.sha.slice(0, 8)} gone` : `${drift.files.join(', ')} owned by ${drift.slices.join(', ')}`;
  return `Drift (${why}): ${what}; plan kept, ticket yellow`;
}

/** The pilot branch's name in `repoDir`, read by synchronous git: a job for `offMain`. */
export const pilotNameIn = (repoDir) => pilotBranch((args) => gitSync(repoDir, ...args));

async function driftOf(repoDir, plan) {
  const sha = plan?.sha;
  const branch = plan?.branch;
  const artefact = plan?.artefact;
  if (typeof sha !== 'string' || !SHA.test(sha)) return { state: 'unchecked', reason: 'the plan has no sha' };
  if (typeof branch !== 'string' || !BRANCH.test(branch)) return { state: 'unchecked', reason: 'the plan has no branch' };
  if (typeof artefact !== 'string' || artefact === '' || artefact.startsWith('-')) return { state: 'unchecked', reason: 'the plan has no artefact' };
  // Imported here, not above: `off-main.mjs` loads the store, whose core loads this module.
  const { offMain } = await import('./off-main.mjs');
  const git = gitIn(repoDir);
  const must = async (args) => {
    const run = await git(args);
    if (run.code !== 0) throw new GitError(`git ${args[0]}: exit 1`);
    return run.stdout;
  };
  try {
    // A command the repo's own config (or a file it includes) names for a fetch to run is refused, never run; the
    // user's global and system helpers still run, so a private origin stays checkable.
    const planted = await git(['config', '--show-scope', '--get-regexp', RUNS_A_COMMAND]);
    const local = planted.stdout.split(/\r?\n/).find((line) => /^(local|worktree)\t/.test(line));
    if (local) return { state: 'unchecked', reason: `the repo's own config sets ${local.split(/\s+/)[1]}` };
    // Origin's branches into its remote-tracking refs and nothing else, whatever `remote.origin.fetch` says; no submodule's remote.
    await must(['fetch', '--quiet', '--no-recurse-submodules', 'origin', '+refs/heads/*:refs/remotes/origin/*']);
    const remote = `refs/remotes/origin/${branch}`;
    const pilot = `refs/remotes/origin/${await offMain('./recut.mjs', 'pilotNameIn', repoDir)}`;
    // A branch deleted on origin, or a sha no object here names, leaves the plan nowhere on its branch.
    if ((await git(['show-ref', '--verify', '--quiet', remote])).code !== 0) return { state: 'gone', sha };
    if ((await git(['rev-parse', '--verify', '--quiet', `${sha}^{commit}`])).code !== 0) return { state: 'gone', sha };
    if ((await git(['merge-base', '--is-ancestor', sha, remote])).code !== 0) return { state: 'gone', sha };
    const base = (await must(['merge-base', sha, pilot])).trim();
    const changed = new Set((await must(['diff', '-z', '--name-only', '--no-renames', base, pilot, '--'])).split('\0').filter(Boolean));
    // The owned files are named by the plan, wherever it is read; whether they changed is the user's repository's to say.
    const ref = await planRefOf(repoDir, plan);
    const owned = await ownedAt(isPrivate(artefact) ? gitIn(ref.dir) : git, ref.sha, ref.artefact);
    const files = [...owned.keys()].filter((file) => changed.has(file)).sort();
    const slices = [...new Set(files.flatMap((file) => owned.get(file)))].sort();
    return files.length ? { state: 'moved', files, slices } : { state: 'ok' };
  } catch (error) {
    // L10: git that cannot answer grants; anything else thrown here is a bug and is said as the reason, never swallowed silently.
    return { state: 'unchecked', reason: error instanceof GitError ? error.message : `planDrift: ${error?.message ?? error}` };
  }
}
