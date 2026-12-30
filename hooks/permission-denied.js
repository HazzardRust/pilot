#!/usr/bin/env node
/**
 * A call auto mode denies to a pilot lane becomes a blocked item (gate-no-stall spec 3, L1, L9).
 *
 * Runs on `PermissionDenied`, which fires on every auto-mode denial and is the only signal
 * Claude Code gives within that hook turn. A pilot lane is the pilot session (no `agent_id`,
 * `agent_type` `pilot:pilot` or `pilot`) or a crew agent (`agent_id`, `agent_type` starting
 * `pilot:`); its denial goes to `postBlocked`, which posts it on the live run's ticket.
 *
 * Every denial, a pilot lane's or not, is first appended to the classifier log
 * (`deck/classifier-log.mjs`, crew-refusals A4), a record no hook reads back (L9).
 *
 * The hook never outputs: its only possible output is `retry`, and a denial stays a denial.
 * Another plugin's agent, a session that is not the pilot's, and any payload it cannot read
 * get nothing, and the denial reaches the model exactly as it would have without the hook.
 *
 * A refused file edit (`Edit`, `Write`, `NotebookEdit`) posts nothing either (blocked-yellow-yields A5): the user
 * cannot run it, so the agent sends `main` one question with its default instead.
 *
 * A no-verdict (`reason` exactly `Classifier unavailable`: the classifier never judged the call)
 * posts nothing the first time, since the agent reissues it and the reissue usually runs; the
 * same call no-verdicted again in the same session within the window posts (blocked-steps L1-L3).
 */

'use strict';

const { readStdin } = require('./lib/stdin.js');
const deck = require('./lib/deck.js');
const { postBlocked } = require('./lib/blocked.js');

const CREW_PREFIX = 'pilot:';
const PILOT_SESSION = ['pilot:pilot', 'pilot'];
/** The file tools whose denial is the agent's question to `main`, never a Blocked item (A5). */
const FILE_TOOLS = ['Edit', 'Write', 'NotebookEdit'];
/** The whole `reason` auto mode gives when its classifier gave no verdict (blocked-steps spec 1); matched exactly. */
const NO_VERDICT = 'Classifier unavailable';

/** Whether a tool is one of the file tools, whose refusal is never posted. */
function isFileTool(toolName) {
  return FILE_TOOLS.includes(toolName);
}

/** Whether this payload is a pilot lane's: the pilot session, or one of its crew agents. */
function isPilotLane(payload) {
  const type = payload.agent_type;
  if (typeof type !== 'string') return false;
  return payload.agent_id ? type.startsWith(CREW_PREFIX) : PILOT_SESSION.indexOf(type) !== -1;
}

/** The tools whose call is a command the user can run, by the shell it runs in. */
const SHELLS = { Bash: 'bash', PowerShell: 'powershell' };

/** The shell a call's command runs in, or undefined when the call is not a shell command. */
function shellOf(payload) {
  const input = payload.tool_input;
  return input && typeof input.command === 'string' && Object.hasOwn(SHELLS, payload.tool_name) ? SHELLS[payload.tool_name] : undefined;
}

/** What was denied, as the item names it: a shell call's command, else the tool's name. */
function commandOf(payload) {
  if (shellOf(payload)) return payload.tool_input.command;
  return typeof payload.tool_name === 'string' ? payload.tool_name : '';
}

/** What a blocked step says of the call beside its command: its shell, folder and the agent's description; {} for another tool. */
function shellFields(payload) {
  const shell = shellOf(payload);
  if (!shell) return {};
  const text = function (value) { return typeof value === 'string' ? value : undefined; };
  return { shell: shell, cwd: text(payload.cwd), description: text(payload.tool_input.description) };
}

/**
 * Log every denial, then post a pilot lane's; always null, so the hook says nothing.
 * `deps`: `deck`, `claims`, `env`, `logDir` (the classifier log's directory, `deckDir()` by default).
 */
async function onDenied(payload, deps) {
  if (!payload || typeof payload !== 'object') return null;
  const repo = deck.projectDir(payload, (deps && deps.env) || process.env);
  const reason = typeof payload.reason === 'string' ? payload.reason : '';
  const noVerdict = reason === NO_VERDICT;
  // Every session's denial is logged, the lane check after it (crew-refusals A4); the ticket is the one the post resolved.
  let filed = null;
  try {
    await laneDenied(payload, repo, reason, noVerdict, Object.assign({}, deps, {
      onTicket: function (found) { filed = found && typeof found.id === 'string' ? found.id : null; },
    }));
  } finally {
    await logRefusal({
      repo: repo,
      ticket: filed,
      agent: typeof payload.agent_type === 'string' ? payload.agent_type : 'main',
      reason: reason,
      tool: typeof payload.tool_name === 'string' ? payload.tool_name : '',
      command: commandOf(payload),
      verdict: noVerdict ? 'no-verdict' : 'refused',
    }, deps && deps.logDir);
  }
  return null;
}

/** Append to the classifier log; a log that cannot load or be written changes nothing (fails open). */
async function logRefusal(entry, dir) {
  try {
    const { appendRefusal } = await import('../deck/classifier-log.mjs');
    appendRefusal(entry, { dir: dir });
  } catch (_err) {
    // The credential check loads with the log, so a log that cannot load writes nothing raw.
  }
}

/** Post a pilot lane's denial as a blocked step; any other denial posts nothing. */
async function laneDenied(payload, repo, reason, noVerdict, deps) {
  if (!isPilotLane(payload) || isFileTool(payload.tool_name)) return;
  const step = {
    repo: repo,
    command: commandOf(payload),
    ...shellFields(payload),
    reason: reason,
    agent: payload.agent_type,
    session: payload.session_id,
    source: noVerdict ? 'no-verdict' : 'denied',
  };
  // Keyed by the call's input, so one SendMessage's no-verdict never marks the next's (L3); a shell
  // call by its command alone, so a reissue with another description or timeout is the same call.
  if (noVerdict && !shellOf(payload)) {
    step.key = String(payload.tool_name) + '\0' + JSON.stringify(payload.tool_input === undefined ? null : payload.tool_input);
  }
  await postBlocked(step, deps);
}

async function main() {
  try {
    await onDenied(JSON.parse(await readStdin()));
  } catch (_err) {
    // A payload this hook cannot read is not one it can attribute to a pilot lane.
  }
  process.exitCode = 0;
}

module.exports = { onDenied: onDenied, isPilotLane: isPilotLane, commandOf: commandOf, shellFields: shellFields, isFileTool: isFileTool };

if (require.main === module) {
  main();
}
