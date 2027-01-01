/**
 * The log command (system-reminders spec 8, A5): the one reader and writer of `~/.claude/pilot/logs.json`,
 * `{ repos: [{ repo, command, at }] }`, keyed by the main checkout so every worktree of a repository shares one. It is
 * the only way a check reads a project's production logs, and only the user sets it: at a terminal outside Claude Code,
 * as `pilot bypass on` is. pilot runs nothing here and cannot prove the command only reads.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { atomicWriteFileSync } from '../hooks/lib/atomic-write.js';
import { pathKey } from '../hooks/lib/platform.js';
import { checkoutKey } from './bypass.mjs';

const USAGE = 'usage: pilot logs | pilot logs set "<command>" | pilot logs clear\n';

const logsFile = (home) => path.join(home, '.claude', 'pilot', 'logs.json');

/** The stored records, none for a missing file. Throws on one that cannot be read, so no write loses records it cannot see. */
function readRepos(file) {
  if (!fs.existsSync(file)) return [];
  let repos;
  try {
    ({ repos } = JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    /* said below */
  }
  if (!Array.isArray(repos)) throw new Error(`${file} cannot be read; fix or remove it first`);
  return repos.filter((each) => typeof each?.repo === 'string' && typeof each.command === 'string');
}

/**
 * `pilot logs`: print this repository's log command, exit 1 when none is set. `set "<command>"` stores it, exit 2 for a
 * caller that is not a user at a terminal (no TTY, or `CLAUDECODE` set at all). `clear` drops it, which needs no terminal.
 * Exit 2 for a usage error, 1 outside a repository or when the file cannot be read or written.
 */
export function logsMain(argv, { cwd, home = os.homedir(), isTTY, env, out, err }) {
  const [word, command, ...rest] = argv;
  const setting = word === 'set' && Boolean(command?.trim()) && !/[\r\n]/.test(command);
  if (rest.length > 0 || !(setting || ([undefined, 'clear'].includes(word) && command === undefined))) {
    err(USAGE);
    return 2;
  }
  if (setting && (!isTTY || env.CLAUDECODE !== undefined)) {
    err('pilot logs: type this yourself in a terminal, outside Claude Code; an agent cannot give itself a log to read\n');
    return 2;
  }
  try {
    const repo = checkoutKey(cwd);
    if (repo === null) throw new Error(`${cwd} is not inside a git repository`);
    const file = logsFile(home);
    const repos = readRepos(file);
    const isHere = (each) => pathKey(each.repo) === pathKey(repo);
    if (word === undefined) {
      const kept = repos.find(isHere);
      if (kept) out(`${kept.command}\n`);
      else err('no log command is set for this repository, so read none of its logs\n');
      return kept ? 0 : 1;
    }
    const kept = repos.filter((each) => !isHere(each));
    if (setting) kept.push({ repo, command: command.trim(), at: new Date().toISOString() });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    atomicWriteFileSync(file, `${JSON.stringify({ repos: kept }, null, 2)}\n`);
    out(setting ? `set: ${command.trim()}\n` : 'cleared\n');
    return 0;
  } catch (e) {
    err(`pilot logs: ${e.message}\n`);
    return 1;
  }
}
