/**
 * The plugin's version, read once from package.json: the one place it is read, so the
 * health route, the MCP server and `pilot status` cannot disagree (daemon-lifecycle spec 3).
 * Beside it, the commit this copy was installed from, since two installs can share a version
 * (installed-commit spec 1-3, ADR NNNN-installed-commit).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
export const PLUGIN_VERSION = pkg.version;
/** package.json's `engines.node`, read here with the version so the file is read once. */
export const ENGINES = pkg.engines?.node;

/** Whether `text` is a full commit id as git writes one; anything else is never shown. */
export const isCommit = (text) => typeof text === 'string' && /^[0-9a-f]{40}$/.test(text);

/**
 * The commit Claude Code's install record holds for the plugin at `root`, or null when it cannot
 * be known: no readable record, no entry for this root (a checkout), or entries that disagree.
 * Never throws, since every deck process reads it on import. `path.relative` compares the paths as
 * the host does, so a drive letter's case does not matter on Windows.
 */
export function installedCommit(root, configDir) {
  try {
    const dir = configDir ?? (process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'));
    const { plugins } = JSON.parse(fs.readFileSync(path.join(dir, 'plugins', 'installed_plugins.json'), 'utf8'));
    const here = Object.values(plugins)
      .flat()
      .filter((entry) => path.isAbsolute(entry?.installPath ?? '') && path.relative(entry.installPath, root) === '');
    const [commit, ...others] = new Set(here.map((entry) => entry.gitCommitSha));
    return others.length === 0 && isCommit(commit) ? commit : null;
  } catch {
    return null;
  }
}

/** This copy's commit, read once: a running deck keeps the one it started with after a reinstall. */
export const PLUGIN_COMMIT = installedCommit(fileURLToPath(new URL('..', import.meta.url)));

/** A version as status and doctor show it: with its commit's first 8 characters, or saying it is unknown. */
export const versionLabel = (version, commit) => `${version ?? 'none'} ${commit ? commit.slice(0, 8) : 'commit unknown'}`;

const parts = (version) => /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? '')?.slice(1).map(Number);

/** Whether `text` is a plain x.y.z version. */
export const isVersion = (text) => typeof text === 'string' && parts(text) !== undefined;

/**
 * Whether version `a` is below `b`, numerically by x.y.z. An absent version counts as
 * older, because every deck before 0.9.3 reports none; so does one that is not x.y.z,
 * since no release of this plugin ever reported such a thing.
 */
export function isOlder(a, b) {
  const left = parts(a);
  const right = parts(b);
  if (!right) throw new Error(`isOlder: ${b} is not a version`);
  if (!left) return true;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] < right[i];
  }
  return false;
}
