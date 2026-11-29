/**
 * A lane of `post-tool.js` (idle-listen S6, rebuilt after QA): on Windows a background `pilot wait` stopped by TaskStop
 * orphans its node, since MSYS breaks the ppid chain a leash would read, so its parked request would hold `listening`
 * true and the let-go would be missed. When the tool was TaskStop and the stopped background command, `tool_response.command`, is a
 * pilot-kind `pilot wait` (no `--as <crew>`), this posts `POST /api/release-wait` for the repository the hook runs in,
 * behind the deck's bearer, and the deck answers that repository's parked pilot waits `stopped`.
 *
 * A lane, not a registration of its own, because the plugin holds one PostToolUse process. It runs after the stop, so
 * it cannot hold the stop itself; it says nothing, sends no pid, path beyond the repository or command text, and fails
 * open on anything it cannot read (no command, the deck down, a refusal).
 */

'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

const { projectDir, releaseWait } = require('./lib/deck.js');

const PILOT_WAIT = /(?:^|[\s;&|(])pilot(?:\.mjs)?\s+wait(?=\s|$)/;

/** Whether `command` is a pilot-kind `pilot wait`: a crew's `--as <kind>` is its own thread's, and is left alone. */
function isPilotWait(command) {
  if (typeof command !== 'string' || !PILOT_WAIT.test(command)) return false;
  const as = /--as\s+(\S+)/.exec(command);
  return as === null || as[1] === 'pilot';
}

/** The lane: answers null always, so it never speaks; a release that fails is swallowed. */
async function run(input) {
  try {
    if (!input || input.tool_name !== 'TaskStop' || !isPilotWait(input.tool_response && input.tool_response.command)) return null;
    const dir = projectDir(input, process.env);
    if (typeof dir !== 'string' || dir === '') return null;
    // The repository the wait listened on: a worktree's or a subdirectory's main checkout (ADR 0091).
    const { listeningRepo } = await import(pathToFileURL(path.join(__dirname, '..', 'deck', 'wait.mjs')).href);
    await releaseWait(listeningRepo(dir));
  } catch (err) {
    // fails open: no deck, a refusal
  }
  return null;
}

module.exports = { isPilotWait: isPilotWait, run: run };
