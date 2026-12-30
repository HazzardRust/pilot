/**
 * `pilot update` (handoff-cache spec 11, 12; L6): update the plugin from a terminal, with no
 * Claude Code session open. It wraps the `claude plugin` CLI and has no downloader of its own:
 * `claude plugin marketplace update pilot`, then `claude plugin update pilot@pilot` unless the
 * marketplace offers the installed version, with the
 * installed version read from Claude Code's install record before and after. `claude plugin update`
 * compares versions only, so newer code at an unchanged version is named by its commit, with the
 * reinstall that fetches it left to the user (installed-commit spec 5). An open session refuses
 * before any call: a newer deck can convert the store, and the older deck that session would start
 * cannot read it then (stop-command A1). `pilot stop` clears the way. An update then puts the
 * installed version's Rune window in place (stop-command L4); a failed download never fails it.
 *
 * `claude` is started by its absolute path off PATH (`claudeBin`) with an argv and no shell, so no
 * word of a call is ever parsed by one.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { defaultGet, ensureRune, runeHost } from '../deck/rune-bin.mjs';
import { installedCommit, isCommit, versionLabel } from '../deck/version.mjs';
import { claudeBin } from '../hooks/lib/platform.js';

const PLUGIN_ID = 'pilot@pilot';
const MARKETPLACE_UPDATE = ['plugin', 'marketplace', 'update', 'pilot'];
const PLUGIN_UPDATE = ['plugin', 'update', PLUGIN_ID];
// A marketplace update is a git fetch: long enough for a slow one, short enough that a hung one says so.
const CLAUDE_TIMEOUT_MS = 120_000;

/** The entry of pilot@pilot, its version checked, in `configDir`'s install record; throws naming what is missing. */
function installedEntry(configDir) {
  const file = path.join(configDir, 'plugins', 'installed_plugins.json');
  let record;
  try {
    record = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`cannot read ${PLUGIN_ID}'s install record ${file}: ${err.code ?? err.message}`);
  }
  const entries = record?.plugins?.[PLUGIN_ID];
  const list = Array.isArray(entries) ? entries : [];
  const entry = list.find((e) => e?.scope === 'user') ?? list[0];
  if (typeof entry?.version !== 'string' || !entry.version) {
    throw new Error(`${PLUGIN_ID} is not installed in ${file}. Install it with: claude plugin install ${PLUGIN_ID}`);
  }
  return entry;
}

/**
 * The pilot marketplace's clone and the version it offers, its `plugin.json` at the install location
 * `known_marketplaces.json` records; empty when either is missing or unreadable, so the plugin
 * update still runs and its own answer is what is said.
 */
function marketplaceOffer(configDir) {
  try {
    const known = JSON.parse(fs.readFileSync(path.join(configDir, 'plugins', 'known_marketplaces.json'), 'utf8'));
    const clone = known?.pilot?.installLocation;
    if (typeof clone !== 'string' || !clone) return {};
    const { version } = JSON.parse(fs.readFileSync(path.join(clone, '.claude-plugin', 'plugin.json'), 'utf8'));
    return { clone, version };
  } catch {
    return {};
  }
}

/**
 * The HEAD commit of the clone at `clone`, or null when it has no `.git` or git fails. `--git-dir`
 * names its own `.git`, because `git -C` would answer for a repository around it.
 */
export function headOf(clone) {
  try {
    const args = [`--git-dir=${path.join(clone, '.git')}`, 'rev-parse', 'HEAD'];
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, windowsHide: true }).trim();
  } catch {
    return null;
  }
}

/** One `claude` call through `run`; a non-zero exit throws the last lines it said. */
async function call(run, argv) {
  const { exitCode, stdout, stderr } = await run(argv);
  if (exitCode !== 0) {
    const said = (String(stderr).trim() || String(stdout).trim() || 'no output').split(/\r?\n/).slice(-3).join('\n');
    throw new Error(`claude ${argv.join(' ')} failed (exit ${exitCode}): ${said}`);
  }
}

/**
 * Read the version, refuse while `sessions` names an open one, update the marketplace, and update the plugin only when
 * the marketplace now offers another version (spec 12); then read the version again. When it did
 * not change, the answer carries the installed and the offered commit, each null when unknown.
 * `run(argv)` answers `{ exitCode, stdout, stderr }`; a call that exits non-zero throws its stderr.
 */
export async function update({ run, home, sessions, configDir = path.join(home, '.claude'), headOf: readHead = headOf }) {
  const before = installedEntry(configDir).version;
  if (sessions.length) return { before, after: before, changed: false, refused: 'open session' };
  await call(run, MARKETPLACE_UPDATE);
  const offer = marketplaceOffer(configDir);
  if (offer.version !== before) await call(run, PLUGIN_UPDATE);
  const { version: after, installPath } = installedEntry(configDir);
  if (after !== before) return { before, after, changed: true, installPath };
  // A clone at another version says nothing about newer code at this one.
  const head = offer.version === after ? readHead(offer.clone) : null;
  return { before, after, changed: false, installPath, installed: installedCommit(installPath, configDir), offered: isCommit(head) ? head : null };
}

/** What `pilot update` prints when it changed nothing: up to date, not comparable, or newer code and how to get it. */
function unchangedText({ after, installed, offered }) {
  if (!installed || !offered) return `pilot ${after} is up to date by version; its commit could not be compared\n`;
  if (installed === offered) return `pilot ${after} is up to date\n`;
  return `pilot ${versionLabel(after, installed)} is installed; the marketplace offers ${versionLabel(after, offered)}, newer code at the same version.
To get it, run:
  claude plugin uninstall ${PLUGIN_ID} --keep-data
  claude plugin install ${PLUGIN_ID}
Pilot comes back off in plain sessions; if you had it on, run: claude plugin enable ${PLUGIN_ID}
A running deck keeps the old code until it restarts; pilot status shows both commits.
`;
}

/** The real runner: `claude` by absolute path, an argv, no shell, its output collected. */
export function runClaude(argv, { env = process.env } = {}) {
  const bin = claudeBin(env);
  if (!bin) return Promise.reject(new Error('claude is not on PATH'));
  return new Promise((resolve, reject) => {
    const child = spawn(bin, argv, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    // Our own timer, not spawn's `timeout`: a grandchild (git) holding the pipes would keep `close` from firing.
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      child.stdout.destroy();
      child.stderr.destroy();
      reject(new Error(`claude ${argv.join(' ')} gave no answer in ${CLAUDE_TIMEOUT_MS / 1000}s`));
    }, CLAUDE_TIMEOUT_MS);
    child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`could not start ${bin}: ${err.message}`));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) reject(new Error(`claude ${argv.join(' ')} was stopped (${signal})`));
      else resolve({ exitCode: code, stdout, stderr });
    });
  });
}

/** The open pilot sessions by name, a pid handed on to another process not among them (#252). */
async function openNames() {
  const { openSessions } = await import('../deck/stop.mjs');
  return openSessions().map(({ name }) => name);
}

/** Puts `version`'s Rune window in its install folder, and answers what to print; it never throws, so it never fails an update. */
async function runeText(rune, { installPath, after }) {
  let state;
  try {
    state = await rune(installPath, after);
  } catch (err) {
    state = { reason: err.message, fetchable: true };
  }
  if (state.source) return `Rune for pilot ${after} is in place\n`;
  const reason = state.reason.replace(/, opening the page$/, '');
  return state.fetchable ? `Rune was not fetched: ${reason}; to get it, run pilot deck\n` : `Rune: ${reason}\n`;
}

/**
 * `pilot update`: prints `pilot <before> -> <after>` or what `unchangedText` says, then the Rune line, exit 0;
 * an open session or a failed call is said on stderr, exit 1; any argument is the usage line, exit 2.
 */
export async function main(args = [], deps = {}) {
  const {
    stdout = (s) => process.stdout.write(s),
    stderr = (s) => process.stderr.write(s),
    env = process.env,
    run = (argv) => runClaude(argv, { env }),
    home = os.homedir(),
    configDir = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'),
    rune = (root, version) => ensureRune(root, runeHost(version, { env }), defaultGet),
  } = deps;
  if (args.length) {
    stderr('usage: pilot update\n');
    return 2;
  }
  try {
    const sessions = deps.sessions ?? (await openNames());
    const result = await update({ run, home, sessions, configDir, headOf: deps.headOf });
    if (result.refused) {
      const open = sessions.length === 1 ? 'a pilot session is open' : `${sessions.length} pilot sessions are open`;
      stderr(`pilot update: ${open}, so pilot ${result.before} is left as it is:\n${sessions.map((name) => `  ${name}\n`).join('')}Run pilot stop, then pilot update again.\n`);
      return 1;
    }
    stdout(result.changed ? `pilot ${result.before} -> ${result.after}\n` : unchangedText(result));
    stdout(await runeText(rune, result));
    return 0;
  } catch (err) {
    stderr(`pilot update: ${err.message}\n`);
    return 1;
  }
}
