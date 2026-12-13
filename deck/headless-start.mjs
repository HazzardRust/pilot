/**
 * The deck's one start for a headless agent (standing-lander §3 Seams, spec 8, ADR 0278 A6): the explorer is its first
 * caller and the lander its second. What every caller gets, whatever it asks for:
 *
 * - The argv is fixed: `claude -p [--restricted] --agent <agent> --settings <file> --tools <tools> --allowedTools <...>
 *   --permission-mode dontAsk`, no shell, no window. Never `bypassPermissions`, whatever the repo's opt-in, and never
 *   `--bare`, so the subscription login is what runs.
 * - The brief reaches the child on stdin, never the command line.
 * - The settings file is written whole and renamed into place under `~/.claude/pilot/`; an unchanged file is not
 *   rewritten, so a start never renames over the file a live child is reading.
 * - The env is a started session's (`sessionEnv`) less the credential and routing variables, plus
 *   `PILOT_DECK_NO_RUN`, so the child bills the subscription and its deck client registers no run.
 * - It refuses under `PILOT_DECK_NO_START` and with no absolute `claude`: `cwd` is a repository, and a `claude.exe`
 *   checked into it would be what a bare name runs.
 */

import { spawn as spawnChild } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { claudeBin, hostPlatform } from '../hooks/lib/platform.js';
import { sessionEnv } from './session.mjs';

/**
 * The credential and routing variables a started child never inherits: in `-p` an inherited API key is used
 * silently, so these would bill the API instead of the subscription. `CLAUDE_CODE_OAUTH_TOKEN` is kept.
 */
const DROPPED = new Set([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
]);

/** `env` less the dropped names, matched without regard to case. */
const withoutKeys = (env) => Object.fromEntries(Object.entries(env ?? {}).filter(([name]) => !DROPPED.has(name.toUpperCase())));

/** The environment a started child gets: `sessionEnv(env)` less the key variables, plus `PILOT_DECK_NO_RUN`. */
export function headlessEnv(env) {
  return { ...withoutKeys(sessionEnv(env)), PILOT_DECK_NO_RUN: '1' };
}

/** A file's text, or null when it cannot be read. */
function readOr(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Write `settings` to `file` whole, renamed into place, unless the file already holds exactly that text. */
function writeSettings(file, settings) {
  const text = `${JSON.stringify(settings, null, 2)}\n`;
  if (readOr(file) === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const partial = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(partial, text);
    fs.renameSync(partial, file);
  } finally {
    fs.rmSync(partial, { force: true });
  }
}

/**
 * The child's argv, after writing its settings: `spec.settingsFile` is a file name under `<home>/.claude/pilot/`.
 * Exported for a caller that pins its own argv; `startHeadless` is the one that spawns.
 */
export function headlessArgs({ agent, tools, allowedTools, settings, settingsFile, restricted = false }, home = os.homedir()) {
  const file = path.join(home, '.claude', 'pilot', path.basename(settingsFile));
  writeSettings(file, settings);
  return [
    '-p', ...(restricted ? ['--restricted'] : []), '--agent', agent, '--settings', file, '--tools', tools,
    '--allowedTools', ...allowedTools, '--permission-mode', 'dontAsk',
  ];
}

/**
 * Start one headless agent in `spec.cwd` with `spec.brief` on its stdin. Returns the child for the caller to watch
 * (`spawn`, `error`, `exit`), or `started: false` with why, having spawned nothing.
 */
export function startHeadless(spec, deps = {}) {
  const env = deps.env ?? process.env;
  // Any value at all, as Start reads it: the one reason to set it is to stop a process starting.
  if (env.PILOT_DECK_NO_START) return { started: false, why: 'starting an agent is turned off on this deck' };
  const claude = deps.claude ?? claudeBin(env, hostPlatform());
  if (!claude || !path.isAbsolute(claude)) return { started: false, why: 'claude was not found on the PATH' };
  const { spawn = spawnChild, home = os.homedir() } = deps;
  const args = headlessArgs(spec, home);

  const child = spawn(claude, args, {
    cwd: spec.cwd,
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'ignore', 'ignore'],
    // The daemon's stripped env (no relative PATH entry), never Start's unstripped one: `cwd` is a repository.
    env: { ...headlessEnv(env), ...withoutKeys(spec.extraEnv), PILOT_DECK_NO_RUN: '1' },
  });
  child.stdin?.on('error', (err) => console.error(`[deck] ${spec.agent} did not take its brief:`, err.message));
  child.stdin?.end(spec.brief);
  return { started: true, child };
}
