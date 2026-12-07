/**
 * The bypass opt-in (bypass-opt-in spec 3, 8; A1, A2): the one reader and writer of
 * `~/.claude/pilot/bypass.json`, `{ repos: [{ repo, at }] }`, keyed by git toplevel. Only `main` adds a
 * record, for a user at a terminal outside Claude Code (an agent's Bash has no TTY and carries `CLAUDECODE`),
 * so no agent can raise its own session's permissions; `off` only removes one. Unreadable means no opt-in.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { pathKey } from '../hooks/lib/platform.js';

export const BYPASS_FILE = 'bypass.json';

const bypassFile = (home) => path.join(home, '.claude', 'pilot', BYPASS_FILE);

const GIT_REDIRECTS = new Set(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']);

/** `dir`'s git toplevel, or null; run from the home, since Windows finds a bare `git` in `cwd` first, and without GIT_REDIRECTS. */
function gitToplevel(dir) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_REDIRECTS.has(name.toUpperCase())));
  const r = spawnSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { cwd: os.homedir(), env, encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.trim() || null : null;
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

const USAGE = 'usage: pilot bypass on | pilot bypass off | pilot bypass\n';

/**
 * `pilot bypass`: print `on` or `off` for the current repository (`off` outside one). `pilot bypass on`:
 * opt it in. `pilot bypass off`: drop its opt-in. Only `on` raises the mode, so only `on` refuses (exit 2)
 * a caller that is not a user at a terminal (no TTY, or `CLAUDECODE` set at all); reading and lowering
 * need no terminal (spec 7). Exit 2 for a usage error, 1 when `on` or `off` cannot write, 0 done.
 */
export function main(argv, { cwd, home, isTTY, env, out, err }) {
  const [word, ...rest] = argv;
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
  out(`${word}\n`);
  return 0;
}
