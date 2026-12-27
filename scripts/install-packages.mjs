/** How a landing, an integration or the lander's gate installs a repository's packages, whatever its package manager, and why an install failed. */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { findCredential } from '../deck/credential.mjs';

export const PNPM_LOCK = 'pnpm-lock.yaml';
/** The most characters of a tool's reason that are repeated. */
const REASON_MOST = 300;

/** This repository's own `git config <key>`, or null: local only, so no other file can name a command to run. */
export function localConfig(cwd, key, env = process.env) {
  const read = spawnSync('git', ['config', '--local', '--no-includes', '--get', key], { cwd, env, encoding: 'utf8', windowsHide: true });
  return (read.status === 0 && read.stdout.trim()) || null;
}

/** How the repository in `cwd` installs: its `pilot.install`, for any other package manager, else its lockfile's exact install. */
export function installCommand(cwd, env = process.env) {
  return localConfig(cwd, 'pilot.install', env) ?? (fs.existsSync(path.join(cwd, PNPM_LOCK)) ? 'pnpm install --frozen-lockfile' : 'npm ci');
}

/** npm's mark on each line of a failure: `npm error`, `npm ERR!` before npm 10. */
const NPM_ERROR = /^npm (?:error|ERR!)\s*/;
/** What npm prints around its reason: the code, where it ran, and where its log is. */
const NPM_FRAME = /^(?:(?:code|errno|syscall|path|signal|command)\b|A complete log of this run)/;

/**
 * The first line of a failed install's output that says why. npm marks its lines and frames the reason with others;
 * pnpm prints `ERR_PNPM_…` on stdout and leaves stderr empty; for any other tool it is the first line that is no warning.
 */
function reasonIn(stderr, stdout) {
  const text = stripVTControlCharacters(stderr.trim() || stdout);
  const lines = text.split(/[\r\n]+/).map((line) => line.trim()).filter(Boolean);
  const npm = lines.filter((line) => NPM_ERROR.test(line)).map((line) => line.replace(NPM_ERROR, '')).filter((line) => line && !NPM_FRAME.test(line));
  const why = npm[0] ?? lines.find((line) => line.startsWith('ERR_'))
    ?? lines.find((line) => !NPM_ERROR.test(line) && !/^(?:npm )?warn/i.test(line)) ?? 'it printed no reason';
  if (findCredential(why)) return 'its output was withheld';
  return why.length > REASON_MOST ? `${why.slice(0, REASON_MOST - 1)}…` : why;
}

/** Install the packages of the repository in `cwd` under `env`; throws `<command> exited <n>: <reason>`, one line. */
export function installPackages(cwd, { env = process.env } = {}) {
  const command = installCommand(cwd, env);
  // A command string and a shell: `npm` is `npm.cmd` on Windows. No output limit: Node would stop a talkative install at 1 MB.
  const run = spawnSync(command, { cwd, env, shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: Infinity, windowsHide: true });
  if (run.status === 0) return;
  // `pilot.install` is the repository's own text, so it can hold a token too.
  const name = findCredential(command) ? 'pilot.install' : command;
  if (run.error) throw new Error(`${name} could not start: ${run.error.message}`);
  throw new Error(`${name} ${run.signal ? `was killed by ${run.signal}` : `exited ${run.status}`}: ${reasonIn(run.stderr, run.stdout)}`);
}
