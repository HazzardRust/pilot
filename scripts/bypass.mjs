/**
 * The bypass opt-in (bypass-opt-in spec 3, 8; A1, A2): the one reader and writer of
 * `~/.claude/pilot/bypass.json`, `{ repos: [{ repo, at }] }`, keyed by git toplevel. Only `main` adds a
 * record, for a user at a terminal outside Claude Code (an agent's Bash has no TTY and carries `CLAUDECODE`),
 * so no agent can raise its own session's permissions; `off` only removes one. Unreadable means no opt-in.
 *
 * It also owns the bypass hint (bypass-discoverable L1-L5, A1-A3, A6): the one line naming `pilot bypass on`
 * and its cost, shown once per repository and pathway. Who was told lives in its own file,
 * `~/.claude/pilot/bypass-told.json`, `{ repos: [{ repo, where, at }] }`, keyed by the main checkout so every
 * worktree of a repository shares one mark; `bypass.json` keeps `setBypass` as its one writer.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { readRefusals } from '../deck/classifier-log.mjs';
import { atomicWriteFileSync } from '../hooks/lib/atomic-write.js';
import { pathKey } from '../hooks/lib/platform.js';

export const BYPASS_FILE = 'bypass.json';
const TOLD_FILE = 'bypass-told.json';
/** The pathways a hint is shown at, each told once (A1). */
const WHERES = ['start', 'blocked'];
const DAY_MS = 24 * 60 * 60 * 1000;

const pilotDir = (home) => path.join(home, '.claude', 'pilot');
const bypassFile = (home) => path.join(pilotDir(home), BYPASS_FILE);
const toldFile = (home) => path.join(pilotDir(home), TOLD_FILE);

const GIT_REDIRECTS = new Set(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']);

/** `git -C dir <args>`'s trimmed stdout, or null; run from the home, since Windows finds a bare `git` in `cwd` first, and without GIT_REDIRECTS. */
function git(dir, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_REDIRECTS.has(name.toUpperCase())));
  const r = spawnSync('git', ['-C', dir, ...args], { cwd: os.homedir(), env, encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

/** `dir`'s git toplevel, or null. */
const gitToplevel = (dir) => git(dir, ['rev-parse', '--show-toplevel']);

/**
 * The main checkout of `dir`'s repository: the directory holding its common `.git`, so a linked worktree
 * maps to the checkout it was added from (A3 verdict). A common dir not named `.git` (a submodule's) keys by
 * the toplevel. Null outside a work tree.
 */
export function checkoutKey(dir) {
  const lines = git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir', '--show-toplevel'])?.split(/\r?\n/);
  if (lines?.length !== 2) return null;
  const [common, top] = lines;
  return path.resolve(path.basename(common) === '.git' ? path.dirname(common) : top);
}

/** The repository of `dir`: its git toplevel, resolved to this platform's spelling; null outside a repository. */
export function repoToplevel(dir) {
  const top = gitToplevel(dir);
  return top ? path.resolve(top) : null;
}

/** The records in the file, or null when it is missing, unreadable or not the expected shape. */
function readRepos(home) {
  try {
    const { repos } = JSON.parse(fs.readFileSync(bypassFile(home), 'utf8'));
    return Array.isArray(repos) ? repos.filter((r) => typeof r?.repo === 'string') : null;
  } catch {
    return null;
  }
}

/** `dir`'s toplevel when its repository is opted in, else null: a missing or unreadable file, or no repository. */
export function bypassedToplevel(dir, { home = os.homedir() } = {}) {
  const repos = readRepos(home);
  // No record, no git: a start with nothing opted in runs no process for this.
  if (!repos?.length) return null;
  const top = repoToplevel(dir);
  return top !== null && repos.some((r) => pathKey(r.repo) === pathKey(top)) ? top : null;
}

/** Whether `dir`'s repository is opted in. A missing or unreadable file, or no repository, is false. */
export const isBypassed = (dir, opts) => bypassedToplevel(dir, opts) !== null;

/** Every opted-in repository key, in file order; none for a missing file, null for one that cannot be read. */
export function bypassedRepos({ home = os.homedir() } = {}) {
  if (!fs.existsSync(bypassFile(home))) return [];
  return readRepos(home)?.map((r) => r.repo) ?? null;
}

/**
 * Record (`on`) or drop the opt-in of `dir`'s repository, writing the file whole and renaming it into
 * place; dropping an opt-in that is not there writes nothing. Throws outside a repository, and on a
 * file that exists but cannot be read, rather than overwrite records it cannot see.
 */
export function setBypass(dir, on, { home = os.homedir() } = {}) {
  const key = repoToplevel(dir);
  if (key === null) throw new Error(`${dir} is not inside a git repository`);
  const file = bypassFile(home);
  let repos = [];
  if (fs.existsSync(file)) {
    repos = readRepos(home);
    if (repos === null) throw new Error(`${file} cannot be read; fix or remove it first`);
  }
  const kept = repos.filter((r) => pathKey(r.repo) !== pathKey(key));
  if (!on && kept.length === repos.length) return;
  repos = kept;
  if (on) repos.push({ repo: key, at: new Date().toISOString() });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const partial = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(partial, `${JSON.stringify({ repos }, null, 2)}\n`);
    fs.renameSync(partial, file);
  } finally {
    fs.rmSync(partial, { force: true });
  }
}

/** The told records, `[]` when the file is missing, null when it exists and cannot be read or is not the expected shape. */
function readTold(home) {
  const file = toldFile(home);
  if (!fs.existsSync(file)) return [];
  try {
    const { repos } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(repos) ? repos.filter((r) => typeof r?.repo === 'string' && typeof r?.where === 'string') : null;
  } catch {
    return null;
  }
}

/** Every worktree's key of the repository whose main checkout is `main`; the main checkout alone when git cannot list them. */
function worktreeKeys(main) {
  const listed = git(main, ['worktree', 'list', '--porcelain'])
    ?.split(/\r?\n/)
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length));
  return (listed?.length ? listed : [main]).map((p) => pathKey(p));
}

/** How many auto-mode stops `classifier.log` holds for any worktree of `main` in the 30 days before `now` (A2). */
function stopsHere(main, logDir, now) {
  const since = now.getTime() - 30 * DAY_MS;
  const recent = readRefusals({ dir: logDir }).filter((r) => Date.parse(r.when) >= since && r.repo !== '');
  if (!recent.length) return 0;
  const keys = worktreeKeys(main);
  return recent.filter((r) => {
    const key = pathKey(r.repo);
    return keys.some((k) => key === k || key.startsWith(k.endsWith(path.sep) ? k : k + path.sep));
  }).length;
}

/** The hint itself: never the word the bypassed start prints (L5), and the measured stops when there are any (A2). */
function hintLine(stops) {
  const count = stops > 0 ? ` Auto mode stopped ${stops} ${stops === 1 ? 'call' : 'calls'} here in 30 days.` : '';
  return (
    "pilot bypass on, typed by you in a terminal, starts this repository's pilot sessions without auto mode's checks: " +
    `deny and ask rules still bind, and nothing else checks the crew's calls.${count}`
  );
}

/**
 * The bypass hint for `dir`'s repository at pathway `where`, or null: outside a repository, opted in, already told
 * there (or ran `pilot bypass on`/`off`, A6), or an unreadable marker or log (L4). Reads only; the caller records it
 * with `recordHint` once the line is shown (L3). `logDir` defaults to `home`'s store, else the deck's.
 */
export function bypassHint(dir, where, { home, logDir, now = () => new Date() } = {}) {
  try {
    if (!WHERES.includes(where)) return null;
    const main = checkoutKey(dir);
    if (main === null) return null;
    // The told marker first: a told repository needs no further git lookup.
    const told = readTold(home ?? os.homedir());
    if (told === null || told.some((r) => r.where === where && pathKey(r.repo) === pathKey(main))) return null;
    // Opted in at this toplevel or at the main checkout: a worktree of an opted-in repository is not told either.
    if (isBypassed(dir, { home }) || isBypassed(main, { home })) return null;
    return hintLine(stopsHere(main, logDir ?? (home === undefined ? undefined : pilotDir(home)), now()));
  } catch {
    return null;
  }
}

/**
 * Mark `dir`'s repository told at `where`, or at every pathway for `all`, writing the marker whole and renaming
 * it into place. Never throws, and never overwrites a marker it cannot read. Unlocked: two writers at once can
 * drop one record, which tells that repository once more (L4).
 */
export function recordHint(dir, where, { home = os.homedir() } = {}) {
  try {
    const wheres = where === 'all' ? WHERES : WHERES.filter((w) => w === where);
    const main = checkoutKey(dir);
    const repos = readTold(home);
    if (!wheres.length || main === null || repos === null) return;
    const key = pathKey(main);
    const at = new Date().toISOString();
    const kept = repos.filter((r) => !(wheres.includes(r.where) && pathKey(r.repo) === key));
    kept.push(...wheres.map((w) => ({ repo: main, where: w, at })));
    fs.mkdirSync(pilotDir(home), { recursive: true });
    atomicWriteFileSync(toldFile(home), `${JSON.stringify({ repos: kept }, null, 2)}\n`);
  } catch {
    // Fails open (L4): an unwritten mark tells the repository once more, nothing worse.
  }
}

const USAGE = 'usage: pilot bypass on | pilot bypass off | pilot bypass | pilot bypass hint start|blocked\n';

/**
 * `pilot bypass`: print `on` or `off` for the current repository (`off` outside one). `pilot bypass on`:
 * opt it in. `pilot bypass off`: drop its opt-in. Only `on` raises the mode, so only `on` refuses (exit 2)
 * a caller that is not a user at a terminal (no TTY, or `CLAUDECODE` set at all); reading and lowering
 * need no terminal (spec 7). `pilot bypass hint start|blocked`: print the hint and mark it told, or print
 * nothing; it writes only the told marker. `on` and `off` mark the repository told at every pathway (A6).
 * Exit 2 for a usage error, 1 when `on` or `off` cannot write, 0 done.
 */
export function main(argv, { cwd, home, isTTY, env, out, err }) {
  const [word, ...rest] = argv;
  if (word === 'hint' && rest.length === 1 && WHERES.includes(rest[0])) {
    const line = bypassHint(cwd, rest[0], { home });
    if (line !== null) {
      out(`${line}\n`);
      recordHint(cwd, rest[0], { home });
    }
    return 0;
  }
  if (rest.length || ![undefined, 'on', 'off'].includes(word)) {
    err(USAGE);
    return 2;
  }
  if (word === undefined) {
    out(isBypassed(cwd, { home }) ? 'on\n' : 'off\n');
    return 0;
  }
  if (word === 'on' && (!isTTY || env.CLAUDECODE !== undefined)) {
    err('pilot bypass: type this yourself in a terminal, outside Claude Code; an agent cannot opt a repository in\n');
    return 2;
  }
  try {
    setBypass(cwd, word === 'on', { home });
  } catch (e) {
    err(`pilot bypass: ${e.message}\n`);
    return 1;
  }
  recordHint(cwd, 'all', { home });
  out(`${word}\n`);
  return 0;
}
