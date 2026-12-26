/**
 * The facts a tool call is (run-facts S1, spec 1, 2; ADR run-facts): an agent was started, an agent stopped, or an
 * agent ran a push. A PostToolUse lane and the SubagentStop hook post them to the deck, which decides whose job each
 * belongs to and asks git what a push moved: the command's own output is never read, since most pushes silence it.
 *
 * Says nothing on any path, and a deck that is down costs the tool call nothing: that fact is missing, and the next
 * push or stop looks at git again.
 */

'use strict';

const deck = require('./lib/deck.js');

/** `git push` as a command of its own, past any `-C <dir>` or `-c <setting>`: not `git stash push`, nor the word in a message. */
const PUSH = /(?:^|[\n;&|({]\s*)git(?:\s+-[Cc]\s*(?:"[^"]*"|'[^']*'|[^\s"']+)|\s+--?[\w-]+(?:=\S+)?)*\s+push(?=\s|$|[;&|)])/;

const named = function (value) { return typeof value === 'string' && value.trim() !== '' ? value : undefined; };

async function post(input, fact) {
  const cwd = named(deck.projectDir(input, process.env));
  if (!cwd) return null;
  // Undefined fields leave with JSON.
  try { await deck.fact(Object.assign({ cwd: cwd }, fact)); } catch (err) { /* no deck, or one that refused it */ }
  return null;
}

/** The lane, as `post-tool.js` calls it. */
async function run(input) {
  const call = (input && input.tool_input) || {};
  if (input && input.tool_name === 'Agent') {
    const answer = input.tool_response || {};
    // Only a launch in the background is seen as it starts; one that has already ended is no start.
    if (answer.status !== 'async_launched' || !named(answer.agentId) || !named(call.subagent_type)) return null;
    const words = named(call.description) || '';
    // A small job's builder names its ticket: a session may have two of them, and a build, under way at once.
    const ticket = /\bitm_[0-9a-f]{1,40}\b/.exec(words);
    const part = /\bS[1-9]\d{0,2}\b/.exec(words);
    return post(input, {
      kind: 'spawned', agentId: answer.agentId, agentType: call.subagent_type,
      part: part ? part[0] : undefined, ticket: ticket ? ticket[0] : undefined, by: named(input.agent_id),
    });
  }
  if (input && (input.tool_name === 'Bash' || input.tool_name === 'PowerShell')) {
    if (!named(input.agent_id) || !named(input.agent_type) || !PUSH.test(named(call.command) || '')) return null;
    return post(input, { kind: 'pushed', agentId: input.agent_id, agentType: input.agent_type });
  }
  return null;
}

/** A SubagentStop: the agent's stop, whatever kind it is; the deck keeps the crew's. */
async function stopped(input) {
  if (!input || !named(input.agent_id) || !named(input.agent_type)) return null;
  return post(input, { kind: 'stopped', agentId: input.agent_id, agentType: input.agent_type });
}

module.exports = { run: run, stopped: stopped };
