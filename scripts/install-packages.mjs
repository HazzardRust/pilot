/** How a landing or an integration installs a repository's packages, whatever its package manager. */

import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const PNPM_LOCK = 'pnpm-lock.yaml';

/** This repository's own `git config <key>`, or null: local only, so no other file can name a command to run. */
export function localConfig(cwd, key) {
  const read = spawnSync('git', ['config', '--local', '--no-includes', '--get', key], { cwd, encoding: 'utf8', windowsHide: true });
  return (read.status === 0 && read.stdout.trim()) || null;
}

/** How the repository in `cwd` installs: its `pilot.install`, for any other package manager, else its lockfile's exact install. */
export function installCommand(cwd) {
  return localConfig(cwd, 'pilot.install') ?? (fs.existsSync(path.join(cwd, PNPM_LOCK)) ? 'pnpm install --frozen-lockfile' : 'npm ci');
}

// A command string, not a file and arguments: `npm` is `npm.cmd` on Windows and needs a shell.
export const installPackages = (cwd) => execSync(installCommand(cwd), { cwd, stdio: 'ignore', windowsHide: true });
