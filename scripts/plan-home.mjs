/**
 * The run store (private-run-files L1-L6): where a run's plan, slice files, brief, notes and record live.
 *
 * `<pilot folder>/plans/<repository key>/` is one local git repository per user repository, and
 * `<slug>/` in it is one run's folder. Agents read and edit plain files there; `savePlan` commits
 * that run's folder and answers the commit, the plan version. A run whose artefact is under
 * `docs/design/` is an old-style run and stays in the user's repository. `planHome` is the one
 * place that tells the two apart, and `planRef` the one that says where a signed plan is read.
 *
 * Everything here is synchronous, and a save may wait for another process's: off the deck's main thread only.
 */

import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { pidAlive } from '../deck/land-child.mjs';
import { isSlug } from '../deck/runs.mjs';
import { storeDir } from '../deck/store-dir.mjs';
import { renameRetrying } from '../hooks/lib/atomic-write.js';
import { pathKey } from '../hooks/lib/platform.js';
import { firstLine } from './pilot-branch.mjs';

const KEY = 'pilot.plans';
const KEY_SHAPE = /^[a-z0-9][a-z0-9-]{0,80}$/;
const OLD = 'docs/design/';
const NEW = 'plans/';
const NEVER_PUSHED = 'private plans are never pushed';

/** Whether a plan's `artefact` is kept in the run store and read at a `planVersion` (L2); any other is old-style. */
export const isPrivate = (artefact) => String(artefact ?? '').replaceAll('\\', '/').startsWith(NEW);
/** Whether a plan's `artefact` says an old-style run, committed under `docs/design/`; with none named, the folder decides (L2). */
export const isOldStyle = (artefact) => String(artefact ?? '').replaceAll('\\', '/').startsWith(OLD);

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const POLL_MS = 50;

/** The environment less what a hook or an alias passes down (`GIT_DIR`, `git -c`, …); where the user keeps their git config stays. */
export const gitEnv = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name) || /^GIT_CONFIG_(GLOBAL|SYSTEM|NOSYSTEM)$/i.test(name)));

/** git in `cwd`: its output trimmed, or git's own first line thrown with its exit code as `status`. */
export function git(cwd, args, input = '') {
  try {
    return execFileSync('git', args, { cwd, input, env: gitEnv(), encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024, windowsHide: true }).trim();
  } catch (err) {
    throw Object.assign(new Error(`git ${args.find((arg) => !arg.startsWith('-'))}: ${firstLine(err)}`), { status: err.status });
  }
}

/** git in the run store at `root`, named outright: a damaged store fails rather than git finding a repository above it. */
export const storeGit = (root, ...args) => git(root, [`--git-dir=${path.join(root, '.git')}`, `--work-tree=${root}`, ...args]);

/** The key `repo`'s config holds, or null; throws, naming it, off the shape, since it becomes a folder name. */
function storedKey(repo) {
  let key;
  try {
    key = git(repo, ['config', '--local', '--get', KEY]);
  } catch (err) {
    if (err.status === 1) return null;
    throw err;
  }
  if (!KEY_SHAPE.test(key)) throw new Error(`${KEY} is ${JSON.stringify(key)}: not a run store's key`);
  return key;
}

/** An origin address as `host/path`, the same for https and ssh, with no user or password; null for a path on this machine. */
function hostAndPath(url) {
  const [, authority, rest] = /^(?!file:)[a-z][a-z0-9+.-]*:\/\/([^/]*)(.*)$/i.exec(url)
    // Two characters or more before the colon, so a Windows drive is a path.
    ?? /^([^/\\]*[^/\\:]{2}):(?!\/\/)(.*)$/.exec(url) ?? [];
  if (authority === undefined) return null;
  const host = authority.slice(authority.lastIndexOf('@') + 1).toLowerCase().replace(/:(22|80|443)$/, '');
  return `${host}/${rest.replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')}`;
}

/** A key from the origin's address without credentials, else from the repository's path (L5): its name, and a hash that tells namesakes apart. */
function newKey(repo) {
  let url = '';
  try {
    url = git(repo, ['config', '--get', 'remote.origin.url']);
  } catch (err) {
    if (err.status !== 1) throw err;
  }
  let named = url && hostAndPath(url);
  if (!named) {
    const common = git(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    const home = path.basename(common) === '.git' ? path.dirname(common) : common;
    // A relative origin is relative to the repository, or two of them would share a key.
    named = pathKey(url ? path.resolve(home, url.replace(/^file:\/\/(?=\/)/i, '')) : home).replaceAll('\\', '/');
  }
  const name = path.posix.basename(named).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `${name || 'repo'}-${createHash('sha256').update(named).digest('hex').slice(0, 12)}`;
}

/** The run store of `repo`: its key is written to the repository's own config once, so clones, worktrees and a move share it. */
function storeRoot(repo) {
  let key = storedKey(repo);
  for (let tries = 0; key === null; tries += 1) {
    const made = newKey(repo);
    try {
      git(repo, ['config', '--local', KEY, made]);
      key = made;
    } catch (err) {
      // Another process may be writing the same key under git's own lock.
      sleep(POLL_MS);
      key = storedKey(repo);
      if (key === null && tries >= 20) throw err;
    }
  }
  return path.resolve(storeDir(), 'plans', key);
}

/** Whether this machine has any run store. */
export const hasStores = () => fs.existsSync(path.resolve(storeDir(), 'plans'));

/** The run store `repo` already has, or null: never makes a key, and starts no git on a machine with no run store. */
function madeStore(repo) {
  const key = hasStores() ? storedKey(repo) : null;
  return key && path.resolve(storeDir(), 'plans', key);
}

/** The run-store folder of run `slug` when it holds the run's record, `run.json`; else null. */
export function storedRun(repo, slug) {
  const root = isSlug(slug) ? madeStore(repo) : null;
  const dir = root && path.join(root, slug);
  return dir && fs.existsSync(path.join(dir, 'run.json')) ? dir : null;
}

/** Every run record in `repo`'s run store that can be read, for the statistics; none with no run store. */
export function storedRecords(repo) {
  const root = madeStore(repo);
  if (!root || !fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter(isSlug).flatMap((slug) => {
    try {
      const record = JSON.parse(fs.readFileSync(path.join(root, slug, 'run.json'), 'utf8'));
      return record?.slug === slug ? [record] : [];
    } catch {
      return []; // a run with no record yet, or one a hand edit broke
    }
  });
}

/** Whether `slug` has a plan under `docs/design/`, in the checkout at `top` or on a branch of its run, local or fetched. */
function isOldRun(top, slug) {
  const artefact = `${OLD}${slug}/architecture.md`;
  if (fs.existsSync(path.join(top, artefact))) return true;
  const branches = [`design/${slug}`, `feat/${slug}`];
  const refs = git(top, ['for-each-ref', '--format=%(refname)', ...branches.flatMap((branch) => [`refs/heads/${branch}`, `refs/remotes/*/${branch}`])]);
  if (!refs) return false;
  const found = git(top, ['cat-file', '--batch-check'], refs.split('\n').map((ref) => `${ref}:${artefact}\n`).join(''));
  return found.split('\n').some((line) => / blob \d+$/.test(line));
}

function assertSlug(slug) {
  if (!isSlug(slug)) throw new Error(`${JSON.stringify(slug)} is not a run's slug: lower-case words joined by hyphens`);
}

/**
 * The folder run `slug` of `repo` keeps its files in, and `file(name)`, a path inside it. `kind` is `store`, or
 * `repo` for an old-style run: the artefact's path decides, and with none named, a plan already under `docs/design/` (L2).
 * Makes no folder.
 */
export function planHome({ repo, slug, artefact }) {
  assertSlug(slug);
  const named = String(artefact ?? '').replaceAll('\\', '/');
  const top = () => path.normalize(git(repo, ['rev-parse', '--show-toplevel']));
  const old = isOldStyle(named) || (!isPrivate(named) && isOldRun(top(), slug));
  const dir = old ? path.join(top(), OLD, slug) : path.join(storeRoot(repo), slug);
  const file = (name) => {
    const at = path.resolve(dir, name);
    if (!at.startsWith(dir + path.sep)) throw new Error(`${JSON.stringify(name)} is outside the run's folder`);
    return at;
  };
  return { kind: old ? 'repo' : 'store', dir, file };
}

/** `planHome`'s folder for a plan's `artefact`, as a string: what `offMain` can carry back, which the `file` function is not. */
export const planDir = ({ repo, artefact }) => planHome({ repo, slug: String(artefact).split(/[\\/]/).at(-2), artefact }).dir;

/**
 * Writes `files`, each name with its text or null to remove it, into run `slug`'s folder in the run store. A file is
 * written whole or not at all, and beside the run stores until it is, so a save or an export at that moment takes no half
 * of one. The deck runs it by `offMain`.
 */
export function writeRunFiles({ repo, slug, files }) {
  const { dir, file } = planHome({ repo, slug, artefact: `${NEW}${slug}/architecture.md` });
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    if (text === null) {
      fs.rmSync(file(name), { force: true });
      continue;
    }
    const half = path.resolve(dir, '..', '..', `${randomBytes(8).toString('hex')}.tmp`);
    try {
      fs.writeFileSync(half, text, { mode: 0o600 });
      renameRetrying(half, file(name));
    } finally {
      fs.rmSync(half, { force: true });
    }
  }
}

/**
 * Where a signed plan is read (L3): `git show <sha>:<artefact>` in the git folder `dir`, with the run's folder at
 * `root` in that commit. A `plans/` artefact is read at its `planVersion` in the run store; any other as it was
 * signed, in `repo` at `plan.sha`.
 */
export function planRef({ repo, plan }) {
  const artefact = String(plan.artefact).replaceAll('\\', '/');
  if (!isPrivate(artefact)) return { dir: repo, sha: plan.sha, artefact: plan.artefact, root: path.posix.dirname(artefact) };
  const inStore = artefact.slice(NEW.length);
  const slug = inStore.split('/')[0];
  assertSlug(slug);
  if (!/^[0-9a-f]{40}$/.test(plan.planVersion ?? '')) {
    throw new Error(`the plan ${artefact} names no plan version (${JSON.stringify(plan.planVersion ?? null)}): run pilot plan save ${slug}`);
  }
  return { dir: storeRoot(repo), sha: plan.planVersion, artefact: inStore, root: slug };
}

/** Who holds the lock folder: its `<pid>-<random>` name, or null when it is free or being handed over. */
function holderOf(lock) {
  try {
    return fs.readFileSync(path.join(lock, 'holder'), 'utf8');
  } catch (err) {
    // On Windows a folder being renamed away refuses the read.
    if (['ENOENT', 'EPERM', 'EACCES', 'EBUSY'].includes(err.code)) return null;
    throw err;
  }
}

/** Renames a lock folder; false when the target is taken, or on Windows while another process has the folder open. */
function moved(from, to) {
  try {
    fs.renameSync(from, to);
    return true;
  } catch (err) {
    if (['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES', 'EBUSY', 'ENOENT'].includes(err.code)) return false;
    throw err;
  }
}

/**
 * Runs `body` holding the run store's lock (L4), a folder beside the index with its holder's pid inside. It is
 * taken, freed and taken over by a rename, so it never exists without its holder. A dead holder's folder moves
 * to a name only that holder has and stays there: of two waiters that saw it dead, the second finds the name
 * taken and cannot move the first one's live lock. One living holder is waited for `wait` ms, then named.
 */
function locked(root, wait, body) {
  const at = (name) => path.join(root, '.git', `pilot-save.${name}`);
  const me = `${process.pid}-${randomBytes(6).toString('hex')}`;
  const lock = at('lock');
  const mine = at(me);
  fs.mkdirSync(mine, { recursive: true });
  try {
    fs.writeFileSync(path.join(mine, 'holder'), me);
    let holder;
    let since;
    while (!moved(mine, lock)) {
      const now = holderOf(lock);
      if (since === undefined || now !== holder) [holder, since] = [now, Date.now()];
      const pid = Number(/^(\d+)-[0-9a-f]+$/.exec(holder ?? '')?.[1]);
      if (pid && !pidAlive(pid) && moved(lock, at(`dead-${holder}`))) continue;
      if (Date.now() - since > wait) throw new Error(`another save still holds ${lock}${pid ? ` (pid ${pid})` : ''}; if no pilot process is saving, delete that folder`);
      sleep(POLL_MS);
    }
    try {
      return body();
    } finally {
      // Refused on Windows only for the moment a waiter reads the holder.
      for (const until = Date.now() + 5000; !moved(lock, mine) && Date.now() < until;) sleep(5);
    }
  } finally {
    fs.rmSync(mine, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** How old one of git's own lock files must be, with this store's lock held, before the git that made it is taken for dead. */
const GIT_LOCK_MS = 10_000;

/** Clears the lock files of a git that was killed with its save, once each is too old to be a git still running. */
function clearGitLocks(gitDir) {
  for (const name of ['index.lock', 'HEAD.lock', 'config.lock', 'refs/heads/main.lock']) {
    const file = path.join(gitDir, name);
    for (const from = Date.now(); ;) {
      const made = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
      if (made === undefined) break;
      if (Date.now() - Math.min(made, from) > GIT_LOCK_MS) fs.rmSync(file, { force: true });
      else sleep(POLL_MS);
    }
  }
}

/** The run store's own settings (L6), over whatever the user's git says everywhere else. Keys as git lists them. */
const settingsOf = (root) => ({
  'core.hookspath': path.join(root, '.git', 'hooks').replaceAll('\\', '/'),
  'core.autocrlf': 'false',
  'core.safecrlf': 'false',
  'core.fsmonitor': 'false',
  'core.longpaths': 'true',
  'commit.gpgsign': 'false',
  // No git left running behind a save, holding files the next one needs.
  'gc.auto': '0',
  'maintenance.auto': 'false',
  // Not user.*, which a global author.* or committer.* would win over.
  'author.name': 'pilot',
  'author.email': 'pilot@localhost',
  'committer.name': 'pilot',
  'committer.email': 'pilot@localhost',
});

const HOOK = `#!/bin/sh\necho '${NEVER_PUSHED}' >&2\nexit 1\n`;
// Above every other attributes file, so none converts a line ending, expands an id or runs a filter.
const ATTRIBUTES = '* -text -ident -filter !eol !working-tree-encoding\n';

function keep(file, text, mode) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (mode) fs.chmodSync(file, mode);
}

/** Makes the run store at `root` or puts its settings right, and refuses one with a remote (L6). Under the lock. */
export function settle(root) {
  const gitDir = path.join(root, '.git');
  if (!['HEAD', 'objects'].every((name) => fs.existsSync(path.join(gitDir, name)))) {
    storeGit(root, 'init', '-q', '--template=', '--object-format=sha1', '-b', 'main');
  }
  const config = new Map(storeGit(root, 'config', '--local', '--list', '-z').split('\0').filter(Boolean).map((entry) => {
    const [key] = entry.split('\n', 1);
    return [key, entry.slice(key.length + 1)];
  }));
  const remote = [...config.keys()].map((key) => /^remote\.(.*)\.(?:url|pushurl)$/.exec(key)?.[1]).find((name) => name !== undefined);
  if (remote !== undefined) throw new Error(`${NEVER_PUSHED}: remove the remote ${JSON.stringify(remote)} from ${root}`);
  const wrong = Object.entries(settingsOf(root)).filter(([key, value]) => config.get(key) !== value);
  // Git takes the last value of a key, so one append sets them all, where `git config` would be one process each.
  const lines = wrong.map(([key, value]) => `[${key.split('.')[0]}]\n\t${key.split('.')[1]} = ${JSON.stringify(value)}\n`);
  if (lines.length) fs.appendFileSync(path.join(gitDir, 'config'), `\n${lines.join('')}`);
  keep(path.join(gitDir, 'hooks', 'pre-push'), HOOK, 0o755);
  keep(path.join(gitDir, 'info', 'attributes'), ATTRIBUTES);
}

/** Whether `dir` holds a file at any depth. */
export const hasFiles = (dir) => fs.existsSync(dir) && fs.readdirSync(dir, { recursive: true, withFileTypes: true }).some((entry) => entry.isFile());

/**
 * Saves run `slug`'s folder, and no other's, as one version: `{ version, changed }`, the full commit. With nothing
 * new it answers the run's last version. Throws, saving nothing, for an old-style run (`artefact` as `planHome`
 * takes it), an empty folder, one with a git repository inside it, a run store with a remote, and a lock one living process holds past `wait` ms.
 */
export function savePlan({ repo, slug, message, artefact }, { wait = 30_000 } = {}) {
  const { kind, dir } = planHome({ repo, slug, artefact });
  if (kind === 'repo') throw new Error(`${slug} is kept in the repository, under ${OLD}${slug}: commit it there`);
  return saveFolder(path.dirname(dir), slug, message, wait);
}

/** `savePlan` for run `slug` of the run store at `root`, whose repository may be gone. */
export function saveFolder(root, slug, message, wait = 30_000) {
  if (!hasFiles(path.join(root, slug))) throw new Error(`${path.join(root, slug)} has no files to save`);
  return locked(root, wait, () => {
    clearGitLocks(path.join(root, '.git'));
    settle(root);
    // Forced past the user's own ignore rules: a file left out would be lost without a word.
    storeGit(root, 'add', '-A', '-f', '--', slug);
    refuseNested(root, slug);
    // The message is read here, under the lock: the lock's tests stop a save at this point.
    const changed = commit(root, slug, `${message ?? ''}`.trim() || `save ${slug}`);
    return { version: storeGit(root, 'rev-list', '-1', 'HEAD', '--', slug), changed };
  });
}

/** Saves private run `slug`'s folder with the record the deck wrote there, as the version `run record`. */
export const saveRecord = ({ repo, slug }) => savePlan({ repo, slug, artefact: `${NEW}${slug}/architecture.md`, message: 'run record' });

/** Unstages `slug` and throws when git took a folder in it as a repository of its own: only a pointer to it would be saved, and its files lost. */
function refuseNested(root, slug) {
  const nested = storeGit(root, 'ls-files', '-s', '-z', '--', slug).split('\0').find((line) => line.startsWith('160000 '));
  if (!nested) return;
  storeGit(root, 'reset', '-q', '--', slug);
  throw new Error(`${nested.slice(nested.indexOf('\t') + 1)} is a git repository, so its files would not be saved: move it out of ${root}, or delete the .git in it; nothing saved`);
}

/** Commits what is staged of `slug`; false when there is nothing new. */
function commit(root, slug, message) {
  try {
    storeGit(root, 'commit', '-q', '-m', message, '--', slug);
    return true;
  } catch (err) {
    if (err.status === 1 && storeGit(root, 'status', '--porcelain', '--', slug) === '') return false;
    throw err;
  }
}

export const USAGE = 'usage: pilot plan dir <slug> | pilot plan save <slug> [-m <message>] | pilot plan move [--dry-run]';

/** `pilot plan dir` and `save`; `move` is `plan-move.mjs`'s: exit 0 with the folder or the version printed, 1 with why not, 2 usage. */
export function main(argv, { cwd = process.cwd(), log = console.log, error = console.error } = {}) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { message: { type: 'string', short: 'm' } } });
  } catch {
    parsed = { positionals: [], values: {} };
  }
  const { positionals: [verb, slug, ...more], values: { message } } = parsed;
  if (!['dir', 'save'].includes(verb) || slug === undefined || more.length || (verb === 'dir' && message !== undefined)) {
    error(USAGE);
    return 2;
  }
  try {
    if (verb === 'save') log(savePlan({ repo: cwd, slug, message }).version);
    else {
      const { kind, dir } = planHome({ repo: cwd, slug });
      if (kind === 'store') fs.mkdirSync(dir, { recursive: true });
      log(dir);
    }
    return 0;
  } catch (err) {
    error(`pilot plan: ${err.message}`);
    return 1;
  }
}
