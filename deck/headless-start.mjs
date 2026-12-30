/**
 * The deck's one start for a headless agent (standing-lander §3 Seams, spec 8, ADR 0278 A6): the explorer is its first
 * caller and the lander its second. What every caller gets, whatever it asks for:
 *
 * - The argv is fixed: `claude -p [--restricted] [--add-dir <dir>]… --agent <agent> --settings <file> --tools <tools> --allowedTools <...>
 *   --permission-mode dontAsk --output-format json`, no shell, no window. Never `bypassPermissions`, whatever the repo's opt-in, and never
 *   `--bare`, so the subscription login is what runs.
 * - The brief reaches the child on stdin, never the command line.
 * - The settings file is written whole and renamed into place under `~/.claude/pilot/`; an unchanged file is not
 *   rewritten, so a start never renames over the file a live child is reading. Its `env` has git check each push for
 *   personal text (push-check A4).
 * - The env is a started session's (`sessionEnv`) less the credential and routing variables, plus
 *   `PILOT_DECK_NO_RUN`, so the child bills the subscription and its deck client registers no run.
 * - It refuses under `PILOT_DECK_NO_START` and with no absolute `claude`: `cwd` is a repository, and a `claude.exe`
 *   checked into it would be what a bare name runs.
 * - Its output goes to a file of its own, which says how it ended (`agent-ending.mjs`), and nothing starts while the
 *   usage limit holds the deck's agents back (usage-limit-wait L2, L4).
 */

import os from 'node:os';
import path from 'node:path';

import { claudeBin, hostPlatform } from '../hooks/lib/platform.js';
import { pushCheckEnv } from '../hooks/push-check.js';
import { limitHold, openEnding } from './agent-ending.mjs';
import { writeSettings } from './run-env.mjs';
import { sessionEnv } from './session.mjs';
import { startProgram } from './starter.mjs';

/**
 * The credential and routing variables a started child never inherits: in `-p` an inherited API key is used
 * silently, so these would bill the API instead of the subscription. `CLAUDE_CODE_OAUTH_TOKEN` is kept.
 */
const DROPPED = new Set(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']);
const isKey = (name) => DROPPED.has(name.toUpperCase()) || name.toUpperCase().startsWith('CLAUDE_CODE_USE_');

/** `env` less the dropped names, matched without regard to case. */
const withoutKeys = (env) => Object.fromEntries(Object.entries(env ?? {}).filter(([name]) => !isKey(name)));

/**
 * A caller's extra variables: only its own `PILOT_*` markers (the lander's `PILOT_LANDER`), never a `PILOT_DECK_*`
 * the deck sets, a `PATH`, `NODE_OPTIONS` or a key variable.
 */
const extraOf = (env) => Object.fromEntries(Object.entries(env ?? {}).filter(([name]) => /^PILOT_/.test(name) && !/^PILOT_DECK_/.test(name)));

/** An `--add-dir` operand: an absolute, normal path with no control character, so it can neither read as a flag nor widen past itself. */
const isAddDir = (dir) => typeof dir === 'string' && path.isAbsolute(dir) && path.resolve(dir) === dir && !/[\0-\x1f\x7f]/.test(dir);

/** Why `spec` cannot be started, or null: an argv word that reads as a flag, a settings file that is no file name, a bypass. */
function specRefusal({ agent, tools, allowedTools, settings, settingsFile, addDirs = [] }) {
  const words = [agent, tools, ...(Array.isArray(allowedTools) ? allowedTools : [])];
  if (!Array.isArray(allowedTools) || allowedTools.length === 0) return 'no allowed tools';
  if (!Array.isArray(addDirs) || !addDirs.every(isAddDir)) return 'an added directory is not an absolute path';
  if (words.some((word) => typeof word !== 'string' || word === '' || word.startsWith('-'))) return 'an argv word is empty or reads as a flag';
  if (typeof settingsFile !== 'string' || !/^[\w-]+\.json$/.test(settingsFile)) return 'the settings file is not a plain .json file name';
  if (settings?.permissions?.defaultMode !== undefined || /bypassPermissions|skipDangerousModePermissionPrompt/.test(JSON.stringify(settings ?? {}))) {
    return 'the settings set a permission mode';
  }
  return null;
}

/** The environment a started child gets: `sessionEnv(env)` less the key variables, plus `PILOT_DECK_NO_RUN`. */
export function headlessEnv(env) {
  return { ...withoutKeys(sessionEnv(env)), PILOT_DECK_NO_RUN: '1' };
}

/**
 * The child's argv, after writing its settings: `spec.settingsFile` is a file name under `<home>/.claude/pilot/`.
 * Exported for a caller that pins its own argv; `startHeadless` is the one that spawns.
 */
export function headlessArgs(spec, home = os.homedir(), env = process.env) {
  const refusal = specRefusal(spec);
  if (refusal) throw new Error(`cannot start ${spec?.agent}: ${refusal}`);
  const { agent, tools, allowedTools, settings, settingsFile, restricted = false, addDirs = [] } = spec;
  const file = path.join(home, '.claude', 'pilot', settingsFile);
  writeSettings(file, { ...settings, env: { ...settings?.env, ...pushCheckEnv(env) } });
  // `--add-dir` takes a list: each dir its own pair, and `--agent`, a one-value flag, closes the last (A11).
  return [
    '-p', ...(restricted ? ['--restricted'] : []), ...addDirs.flatMap((dir) => ['--add-dir', dir]), '--agent', agent, '--settings', file, '--tools', tools,
    '--allowedTools', ...allowedTools, '--permission-mode', 'dontAsk', '--output-format', 'json',
  ];
}

/**
 * Start one headless agent in `spec.cwd` with `spec.brief` on its stdin. Returns the child for the caller to watch
 * (`spawn`, `error`, `exit`; its pid comes with `spawn`) and the id of the file its output goes to, for `endingOf`; or
 * `started: false` with why, having spawned nothing, `limited` while the usage limit's wait lasts. With `spec.outlives`
 * the agent runs on when the deck ends.
 */
export function startHeadless(spec, deps = {}) {
  const env = deps.env ?? process.env;
  // Any value at all, as Start reads it: the one reason to set it is to stop a process starting.
  if (env.PILOT_DECK_NO_START) return { started: false, why: 'starting an agent is turned off on this deck' };
  const claude = deps.claude ?? claudeBin(env, hostPlatform());
  if (!claude || !path.isAbsolute(claude)) return { started: false, why: 'claude was not found on the PATH' };
  const hold = limitHold(Number(deps.now?.() ?? Date.now()));
  if (hold) return { started: false, limited: true, why: `the usage limit was reached; the next try is at ${new Date(hold.retryAt).toISOString()}` };
  const { spawn = startProgram, home = os.homedir() } = deps;
  let args;
  try {
    args = headlessArgs(spec, home, env);
  } catch (err) {
    return { started: false, why: err.message };
  }

  const ending = openEnding();
  const output = ending?.fd ?? 'ignore';
  const child = spawn(claude, args, {
    cwd: spec.cwd,
    shell: false,
    windowsHide: true,
    detached: spec.outlives === true,
    stdio: ['pipe', output, output],
    // The daemon's stripped env (no relative PATH entry), never Start's unstripped one: `cwd` is a repository.
    env: { ...headlessEnv(env), ...extraOf(spec.extraEnv) },
  }, spec.brief);
  // `startProgram` took the brief above; a child of `child_process` takes it here.
  child.stdin?.on('error', (err) => console.error(`[deck] ${spec.agent} did not take its brief:`, err.message));
  child.stdin?.end(spec.brief);
  return { started: true, child, ...(ending && { ending: ending.id }) };
}
