#!/usr/bin/env node
/**
 * The PostToolUse hook on TaskStop (idle-listen S6, rebuilt after QA): on Windows a background `pilot wait` stopped by
 * TaskStop orphans its node, since MSYS breaks the ppid chain a leash would read, so its parked request would hold
 * `listening` true and the let-go would be missed. When the stopped task's `tool_response.command` is a pilot-kind
 * `pilot wait` (no `--as <crew>`), this posts `POST /api/release-wait` for the repository the hook runs in, behind the
 * deck's bearer, and the deck answers that repository's parked pilot waits `stopped`.
 *
 * A registration of its own, beside `post-tool.js`, because its matcher spawns it on TaskStop alone. It runs after the
 * stop, so it cannot hold the stop itself; it prints nothing, sends no pid, path beyond the repository or command
 * text, and fails open on anything it cannot read (no command, the deck down, a refusal): exit 0, always.
 */

'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

const { projectDir, releaseWait } = require('./lib/deck.js');
const { readStdin } = require('./lib/stdin.js');

const PILOT_WAIT = /(?:^|[\s;&|(])pilot(?:\.mjs)?\s+wait(?=\s|$)/;

/** Whether `command` is a pilot-kind `pilot wait`: a crew's `--as <kind>` is its own thread's, and is left alone. */
function isPilotWait(command) {
  if (typeof command !== 'string' || !PILOT_WAIT.test(command)) return false;
  const as = /--as\s+(\S+)/.exec(command);
  return as === null || as[1] === 'pilot';
}

async function main() {
  try {
    const input = JSON.parse(await readStdin());
    if (!input || input.tool_name !== 'TaskStop' || !isPilotWait(input.tool_response && input.tool_response.command)) return;
    const dir = projectDir(input, process.env);
    if (typeof dir !== 'string' || dir === '') return;
    // The repository the wait listened on: a worktree's or a subdirectory's main checkout (ADR 0091).
    const { listeningRepo } = await import(pathToFileURL(path.join(__dirname, '..', 'deck', 'wait.mjs')).href);
    await releaseWait(listeningRepo(dir));
  } catch (err) {
    // fails open: an unreadable payload, no deck, a refusal
  }
}

module.exports = { isPilotWait: isPilotWait, main: main };

if (require.main === module) main().then(function () { process.exitCode = 0; });
