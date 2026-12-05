/**
 * The bypass opt-in (bypass-opt-in spec 3, 8; A1, A2): which repositories the user has chosen to
 * start with permissions bypassed, on this machine. The one reader and writer of
 * `~/.claude/pilot/bypass.json`, `{ repos: [{ repo, at }] }`, keyed by the repository's git toplevel,
 * so a subdirectory start counts and a directory outside any repository never does.
 *
 * Only `main` writes it, and only for a user at an interactive terminal outside Claude Code: an
 * agent's Bash has no TTY on stdin and stdout, and always carries `CLAUDECODE`, so no agent can raise
 * its own session's permissions through this file. Unreadable means no opt-in: the start is today's.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const BYPASS_FILE = 'bypass.json';

const bypassFile = (home) => path.join(home, '.claude', 'pilot', BYPASS_FILE);

/** `git rev-parse --show-toplevel` in `cwd`: its line, or null when git fails or `cwd` is no repository. */
function gitToplevel(cwd) {
  const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

/** Two keys name one repository; Windows paths without regard to case, as the file system does. */
const sameKey = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** The repository key of `dir`: its git toplevel, resolved to this platform's spelling; null outside a repository. */
export function repoKey(dir, { git = gitToplevel } = {}) {
  const top = git(dir);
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

/** Whether `dir`'s repository is opted in. A missing or unreadable file, or no repository, is false. */
export function isBypassed(dir, { home = os.homedir(), git } = {}) {
  const repos = readRepos(home);
  // No record, no git: a start with nothing opted in runs no process for this.
  if (!repos?.length) return false;
  const key = repoKey(dir, { git });
  return key !== null && repos.some((r) => sameKey(r.repo, key));
}

/**
 * Record (`on`) or drop the opt-in of `dir`'s repository, writing the file whole and renaming it into
 * place. Throws outside a repository, and on a file that exists but cannot be read, rather than
 * overwrite records it cannot see.
 */
export function setBypass(dir, on, { home = os.homedir(), git } = {}) {
  const key = repoKey(dir, { git });
  if (key === null) throw new Error(`${dir} is not inside a git repository`);
  const file = bypassFile(home);
  let repos = [];
  if (fs.existsSync(file)) {
    repos = readRepos(home);
    if (repos === null) throw new Error(`${file} cannot be read; fix or remove it first`);
  }
  repos = repos.filter((r) => !sameKey(r.repo, key));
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

const USAGE = 'usage: pilot bypass on\n';

/**
 * `pilot bypass on`: opt the current repository in. Exit 2 for a usage error and for any caller that
 * is not a user at a terminal (no TTY, or `CLAUDECODE` set at all); 1 outside a repository; 0 done.
 */
export function main(argv, { cwd, home, isTTY, env, out, err }) {
  if (argv.length !== 1 || argv[0] !== 'on') {
    err(USAGE);
    return 2;
  }
  if (!isTTY || env.CLAUDECODE !== undefined) {
    err('pilot bypass: type this yourself in a terminal, outside Claude Code; an agent cannot opt a repository in\n');
    return 2;
  }
  try {
    setBypass(cwd, true, { home });
  } catch (e) {
    err(`pilot bypass: ${e.message}\n`);
    return 1;
  }
  out('on\n');
  return 0;
}
