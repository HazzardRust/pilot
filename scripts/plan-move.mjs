/**
 * `pilot plan move` (private-run-files spec 6; L11, A4): finished runs' folders go from `docs/design/` into the
 * run store, and out of the repository by one PR the user merges. The files are read from git at the pilot
 * branch's tip, never from a checkout, and no checkout or index is touched: the branch is made from tree objects.
 * Nothing is removed until every copied file has been read back equal. History is not rewritten, and a file that
 * names a moved folder is left as written; the PR says how many do.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { hostFor } from '../deck/host.mjs';
import { KIND_TICKET, isOpen } from '../deck/items.mjs';
import { isSlug } from '../deck/runs.mjs';
import { readDeck, readOnlyStore } from '../deck/store-core.mjs';
import { storeDir } from '../deck/store-dir.mjs';
import { storeBytes } from '../deck/store-text.mjs';
import { assertPushable, namePilotBranch, pilotBranch } from './pilot-branch.mjs';
import { USAGE, git as gitIn, gitEnv, planHome, savePlan } from './plan-home.mjs';
import { runRef, runRemote, shortRef } from './remotes.mjs';

const RUNS = 'docs/design/';
const ADRS = 'docs/adr/';
/** The branches this command makes, each named for its base and the folders it removes. */
const MOVE = 'chore/plan-move-';
/** How many open PRs on a head are read, so a fork's PR of that branch name cannot hide this repository's. */
const LIST_LIMIT = 30;

/** Each of `names`, an object id or `<rev>:<path>`, as its bytes in the git folder `dir`; null for one that is not there. */
function readObjects(dir, names) {
  if (!names.length) return [];
  const out = execFileSync('git', ['cat-file', '--batch'], { cwd: dir, input: `${names.join('\n')}\n`, env: gitEnv(), stdio: 'pipe', maxBuffer: Infinity, windowsHide: true });
  let at = 0;
  return names.map(() => {
    const end = out.indexOf('\n', at);
    const size = / (\d+)$/.exec(out.toString('utf8', at, end))?.[1];
    at = end + 1;
    if (size === undefined) return null;
    const bytes = out.subarray(at, at + Number(size));
    at += Number(size) + 1;
    return bytes;
  });
}

/** The files `ls-tree` lists of `rev` under `dir`: `{ mode, oid, name }`. */
function filesOf(repo, rev, dir) {
  return gitIn(repo, ['ls-tree', '-r', '-z', '--full-tree', rev, ...(dir ? [dir] : [])]).split('\0').filter(Boolean).map((line) => {
    const tab = line.indexOf('\t');
    const [mode, , oid] = line.slice(0, tab).split(' ');
    return { mode, oid, name: line.slice(tab + 1) };
  });
}

/** The run folders under `docs/design/` at `base`, each with its files; a file beside them is in none. */
function runFolders(repo, base) {
  const folders = new Map();
  for (const file of filesOf(repo, base, RUNS)) {
    const [slug, ...rest] = file.name.slice(RUNS.length).split('/');
    if (rest.length) folders.set(slug, [...(folders.get(slug) ?? []), { ...file, inside: rest.join('/') }]);
  }
  return folders;
}

const baseOf = (git) => runRef(runRemote(git), pilotBranch(git));

/** A record's run has ended: closed or given up. `planned` is a plan whose build is still to come. */
const ended = (record) => record?.finished !== undefined && record.finished !== 'planned';

/** Whether two records are of one run, by their tickets, or by feature name when one has none: a slug alone may be another repository's, or an earlier run's. */
function sameRun(one, other) {
  const field = [one, other].every(({ ticket }) => typeof ticket === 'string') ? 'ticket' : 'feature';
  return typeof one[field] === 'string' && one[field] === other[field];
}

/**
 * The committed run record's bytes say a run that has not ended, and none of the store's records of that slug, `own`, is
 * that run's: the committed one is only a mirror (ADR 0028) and lags. One that does not parse is unsure, so it is unfinished.
 */
function committedUnfinished(bytes, own) {
  if (bytes === null) return false;
  try {
    const committed = JSON.parse(bytes.toString('utf8'));
    return !ended(committed) && !own.some(({ record }) => sameRun(committed, record));
  } catch {
    return true;
  }
}

/** Whether a branch name holds `slug` as whole words: `feat/<slug>`, `slice/<slug>-s2`, `qa/<slug>-wip`. */
const carries = (branch, slug) => new RegExp(`(?:^|[/-])${slug}(?:[/-]|$)`).test(branch);

/**
 * The run folders on the pilot branch as last fetched: `finished`, by slug, and `live`, each with why. `deck` is
 * `() => ({ items, records })`, the store as it is when asked. A ticket or record counts by its slug whatever
 * directory it was written under, since a run may be recorded from another clone or a worktree; unsure is live.
 */
export function finishedRuns({ repo, deck }) {
  const git = (args) => gitIn(repo, args);
  const base = baseOf(git);
  const folders = runFolders(repo, base);
  if (!folders.size) return { finished: [], live: [] };
  const { items, records = [] } = deck();
  const tickets = items.filter((item) => item?.kind === KIND_TICKET && isOpen(item));
  const recorded = new Map([...folders.keys()].map((slug) => [slug, records.filter((entry) => entry?.record?.slug === slug)]));
  const branches = git(['for-each-ref', '--format=%(refname)', '--no-merged', base, 'refs/heads', 'refs/remotes']).split('\n')
    .map((ref) => [shortRef(ref), ref.replace(/^refs\/(?:heads|remotes\/[^/]+)\//, '')])
    .filter(([, branch]) => !branch.startsWith(MOVE));
  const asked = [...folders.keys()].filter(isSlug);
  const committed = new Map(readObjects(repo, asked.map((slug) => `${base}:${RUNS}${slug}/run.json`)).map((bytes, at) => [asked[at], bytes]));

  const why = (slug, files) => {
    if (!isSlug(slug)) return "its name is not a run's";
    const own = recorded.get(slug);
    const named = new RegExp(`${RUNS}${slug}(?![a-z0-9-])`);
    // A ticket split off a run names that run's plan in its body, and has no plan of its own until it starts.
    const ticket = tickets.find(({ id, plan, body }) => plan?.slug === slug || named.test(`${plan?.artefact ?? ''}\n${body ?? ''}`.replaceAll('\\', '/'))
      || own.some(({ record }) => record.ticket === id));
    if (ticket) return `open ticket ${ticket.id}: ${ticket.title}`;
    const record = own.find((entry) => !ended(entry.record));
    if (record) return `unfinished run record in ${record.repo}`;
    if (committedUnfinished(committed.get(slug), own)) return `its run record ${RUNS}${slug}/run.json is unfinished, and the deck holds no other of that run`;
    const branch = branches.find(([, name]) => carries(name, slug));
    if (branch) return `unmerged branch ${branch[0]}`;
    const link = files.find(({ mode }) => !mode.startsWith('100'));
    return link ? `${link.name} is a link, not a file` : null;
  };
  const judged = [...folders].map(([slug, files]) => ({ slug, why: why(slug, files) }));
  return { finished: judged.filter((run) => run.why === null).map((run) => run.slug), live: judged.filter((run) => run.why !== null) };
}

/** Copies each folder into the run store, saves it, and throws, naming the first file that does not read back equal. */
function copyAll(repo, slugs, folders) {
  const files = slugs.flatMap((slug) => folders.get(slug));
  const bytes = new Map(readObjects(repo, files.map(({ oid }) => oid)).map((found, at) => [files[at].name, found]));
  let root;
  for (const slug of slugs) {
    // Named as a new run's: a finished one still under docs/design/ would count as old and be refused.
    const run = { repo, slug, artefact: `plans/${slug}/architecture.md` };
    const home = planHome(run);
    root = path.dirname(home.dir);
    const wrong = folders.get(slug).map(({ inside, name }) => ({ at: home.file(inside), text: bytes.get(name) }))
      .filter(({ at, text }) => !(fs.existsSync(at) && fs.readFileSync(at).equals(text)));
    // What the store already holds under this name becomes a version of its own before it is written over.
    if (wrong.some(({ at }) => fs.existsSync(at))) savePlan({ ...run, message: `${slug} before the move` });
    for (const { at, text } of wrong) {
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, text);
    }
    savePlan({ ...run, message: `move ${slug} out of the repository` });
  }
  const stored = new Map(filesOf(root, 'HEAD').map(({ name, oid }) => [name, oid]));
  const back = readObjects(root, files.map(({ name }) => stored.get(name.slice(RUNS.length)) ?? 'none'));
  const bad = files.find(({ name }, at) => !back[at]?.equals(bytes.get(name)));
  if (bad) throw new Error(`${bad.name} does not read back equal from ${root}: nothing removed, no PR; run it again`);
}

/** A commit on `base` without the folders of `slugs`, made from tree objects: no index and no checkout. */
function removal(git, repo, base, slugs, message) {
  const gone = new Set(slugs);
  const list = (tree) => git(['ls-tree', '-z', '--full-tree', tree]).split('\0').filter(Boolean);
  const nameOf = (line) => line.slice(line.indexOf('\t') + 1);
  const make = (lines) => gitIn(repo, ['mktree', '-z'], lines.map((line) => `${line}\0`).join(''));
  /** `tree` with its folder `name` replaced by the tree of `lines`, or dropped with none left. */
  const within = (tree, name, lines) => list(tree).filter((line) => nameOf(line) !== name).concat(lines.length ? [`040000 tree ${make(lines)}\t${name}`] : []);
  const design = list(`${base}:docs/design`).filter((line) => !gone.has(nameOf(line)));
  const tree = make(within(base, 'docs', within(`${base}:docs`, 'design', design)));
  return git(['commit-tree', tree, '-p', base, '-m', message]);
}

/** The files at `base`, outside the moved folders, that name one of them by its path. */
function namersOf(git, base, slugs) {
  const gone = new Set(slugs.map((slug) => `${RUNS}${slug}`));
  let found;
  try {
    found = git(['grep', '-z', '-o', '-I', '-E', `${RUNS}[a-z0-9-]+`, base]);
  } catch (err) {
    if (err.status !== 1) throw err; // 1: no file does
    return [];
  }
  const files = found.split('\n').map((line) => line.slice(base.length + 1).split('\0')).filter(([file, named]) => gone.has(named) && !gone.has(file.split('/', 3).join('/')));
  return [...new Set(files.map(([file]) => file))];
}

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The PR as others read it: no ticket, no reason a folder stayed. */
function prText(moved, namers) {
  const records = namers.filter((file) => file.startsWith(ADRS)).length;
  return {
    title: `chore: move ${count(moved.length, 'finished run folder')} out of the repository`,
    body: [
      `- **What changes**: ${count(moved.length, 'folder')} of finished working notes under \`${RUNS}\` ${moved.length === 1 ? 'is' : 'are'} removed. Each file was first copied to a private folder and read back equal. No code changes.`,
      '- **Why**: These are plans and notes for work that has ended. They are not documents for other readers.',
      `- **What you'll notice**: ${count(namers.length, 'file')} left here ${namers.length === 1 ? 'names' : 'name'} a removed folder by its path, ${count(records, 'decision record')} among them. They stay as written, so those paths now lead to old commits only.`,
      '- **Can it be undone**: Yes, by reverting this change. History is not rewritten: old commits still hold every removed file.',
      '', '<details><summary>Folders removed</summary>', '', ...moved.map((slug) => `- \`${RUNS}${slug}/\``), '', '</details>', '',
    ].join('\n'),
  };
}

/** The open PR of an earlier move, or null. */
function openMove(git, host, base) {
  const refs = git(['for-each-ref', '--format=%(refname:lstrip=3)', '--no-merged', base, `refs/remotes/origin/${MOVE}*`]).split('\n').filter(Boolean);
  for (const head of refs) {
    const pr = host.reviews({ head, state: 'open', limit: LIST_LIMIT }).find((open) => open?.crossRepo === false);
    if (pr) return { number: pr.number };
  }
  return null;
}

/** The commit `ref` names, or null. */
const commitAt = (git, ref) => git(['for-each-ref', '--format=%(objectname)', ref]) || null;

/**
 * Moves every finished run's folder: `{ moved, left, pr, branch, text }`. `pr` is the PR's `{ number }`, null with no
 * host (`host` null, or a run remote other than origin), when `branch` is a local branch left for the user. Run
 * again, it moves nothing and names the PR still open, or that branch. With `dryRun` nothing is copied, made or
 * pushed, and `text` is the PR it would open. `repo` is the checkout's top folder; `deck` as `finishedRuns` takes it;
 * `log` is told when the copying starts, which takes most of a second a folder.
 */
export function movePlans({ repo, deck, host, dryRun = false, log = () => {} }) {
  const git = (args) => gitIn(repo, args);
  const { name } = namePilotBranch({ git, host });
  const runs = runRemote(git);
  const reviewer = runs === 'origin' ? host : null;
  // Origin whatever the run remote is, even none: a `feat/` branch another clone pushed lives there. Every branch, since a
  // single-branch clone's own refspec fetches one.
  for (const remote of git(['remote']).split('\n').filter((known) => known === 'origin' || known === runs)) git(['fetch', '-q', remote, `+refs/heads/*:refs/remotes/${remote}/*`]);
  const base = commitAt(git, baseOf(git));
  if (!base) throw new Error(`there is no branch ${shortRef(baseOf(git))}: run \`pilot base\`, which makes it, then this again`);
  const { finished, live } = finishedRuns({ repo, deck });
  const nothing = { moved: [], left: live, pr: null, branch: null, text: null };
  const open = reviewer && openMove(git, reviewer, base);
  if (open) return { ...nothing, pr: open };
  const branchFor = (slugs) => `${MOVE}${createHash('sha256').update([base, ...slugs].join('\n')).digest('hex').slice(0, 10)}`;
  const kept = (slugs) => !reviewer && commitAt(git, `refs/heads/${branchFor(slugs)}`);
  if (!finished.length) return nothing;
  if (kept(finished)) return { ...nothing, branch: branchFor(finished) };
  if (dryRun) return { ...nothing, moved: finished, text: prText(finished, namersOf(git, base, finished)) };

  log(`copying ${count(finished.length, 'folder')} to the private store, about a second each`);
  copyAll(repo, finished, runFolders(repo, base));
  // Asked again: a run may have started while the files were copied.
  const now = finishedRuns({ repo, deck });
  const moved = finished.filter((slug) => now.finished.includes(slug));
  const left = now.live;
  if (!moved.length) return { ...nothing, left };
  const branch = branchFor(moved);
  if (kept(moved)) return { ...nothing, left, branch };
  const text = prText(moved, namersOf(git, base, moved));
  // One already pushed is a move that stopped before its PR.
  const pushed = reviewer && commitAt(git, `refs/remotes/origin/${branch}`);
  const commit = pushed || removal(git, repo, base, moved, `${text.title}\n\nOld commits still hold them.`);
  if (!reviewer) {
    git(['update-ref', `refs/heads/${branch}`, commit, '']);
    return { moved, left, pr: null, branch, text };
  }
  const refspec = `${commit}:refs/heads/${branch}`;
  assertPushable(refspec, { git });
  git(['push', '-q', 'origin', refspec]);
  const { number } = reviewer.open({ base: name, head: branch, title: text.title, body: text.body });
  return { moved, left, pr: { number }, branch, text };
}

/** The deck's store, read and never written; throws with none, since then no run can be told to have ended. */
function storedDeck() {
  if (storeBytes(storeDir()) === 0) throw new Error(`no deck store in ${storeDir()}, so which runs are live is unknown; nothing moved`);
  readOnlyStore();
  return readDeck();
}

/** `pilot plan move`, `argv` what follows it: exit 0 when done, 1 with why not, 2 usage. */
export function main(argv, { cwd = process.cwd(), log = console.log, error = console.error } = {}) {
  const dryRun = argv[0] === '--dry-run';
  if (argv.length > Number(dryRun)) {
    error(USAGE);
    return 2;
  }
  try {
    moveCommand({ cwd, dryRun, log });
    return 0;
  } catch (err) {
    error(`pilot plan: ${err.message}`);
    return 1;
  }
}

/** Prints each folder moved or left with why, then the PR, or the branch when there is no host. */
function moveCommand({ cwd, dryRun, log }) {
  const repo = path.normalize(gitIn(cwd, ['rev-parse', '--show-toplevel']));
  const { moved, left, pr, branch, text } = movePlans({ repo, deck: storedDeck, host: hostFor(repo), dryRun, log });
  for (const slug of moved) log(`${dryRun ? 'would move' : 'moved'} ${slug}`);
  for (const { slug, why } of left) log(`left ${slug}: ${why}`);
  log(`${dryRun ? 'would move' : 'moved'} ${moved.length}, left ${left.length}`);
  if (dryRun && text) log(`the PR would read:\n\n${text.title}\n\n${text.body}`);
  else if (pr) log(moved.length ? `PR #${pr.number} opened: merge it to remove them; old commits still hold the files` : `PR #${pr.number} is already open: merge it, then run this again for any folder finished since`);
  else if (branch) log(moved.length ? `no host here, so no PR: the branch ${branch} removes them; merge it yourself` : `the branch ${branch} already removes them: merge it yourself`);
  else if (!moved.length) log('nothing to move');
}
