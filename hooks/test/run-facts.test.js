#!/usr/bin/env node
/**
 * run-facts S1 (spec 1, 2): which tool calls and stops a hook posts to the deck as facts. Each test has its own stub
 * deck, so nothing here reaches a real one.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');

const runFacts = require('../run-facts.js');
const subagentStop = require('../subagent-stop.js');
const { MODULES } = require('../post-tool.js');

const REPO = path.join(os.tmpdir(), 'pilot-facts-repo');

/** A stub deck on a port of its own; the facts posted to it, in order. */
async function stubDeck(t) {
  const facts = [];
  const server = http.createServer(function (request, response) {
    let body = '';
    request.on('data', function (chunk) { body += chunk; });
    request.on('end', function () {
      if (request.url === '/api/fact') facts.push(JSON.parse(body));
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{}');
    });
  });
  await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve); });
  const before = { PILOT_DECK_PORT: process.env.PILOT_DECK_PORT, CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR };
  process.env.PILOT_DECK_PORT = String(server.address().port);
  delete process.env.CLAUDE_PROJECT_DIR;
  t.after(function () {
    for (const name of Object.keys(before)) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
    server.close();
  });
  return facts;
}

const agentCall = function (over) {
  return Object.assign({
    hook_event_name: 'PostToolUse', cwd: REPO, tool_name: 'Agent',
    tool_input: { description: 'Build S2 of kettle', prompt: 'S9 is not the part', subagent_type: 'pilot:pilot-implementer' },
    tool_response: { status: 'async_launched', agentId: 'a1' },
  }, over);
};
const shell = function (command, over) {
  return Object.assign({ cwd: REPO, agent_id: 'a1', agent_type: 'pilot:pilot-implementer', tool_name: 'Bash', tool_input: { command: command }, tool_response: {} }, over);
};

test('a spawn is a fact, with the part its description names', async function (t) {
  const facts = await stubDeck(t);
  assert.strictEqual(await runFacts.run(agentCall()), null);
  await runFacts.run(agentCall({ agent_id: 'p1', tool_input: { description: 'Review it', subagent_type: 'pilot:typescript-reviewer' } }));
  await runFacts.run(agentCall({ tool_response: {} }));
  await runFacts.run(agentCall({ tool_response: { status: 'completed', agentId: 'a3' } }));
  assert.deepStrictEqual(facts, [
    { cwd: REPO, kind: 'spawned', agentId: 'a1', agentType: 'pilot:pilot-implementer', part: 'S2' },
    { cwd: REPO, kind: 'spawned', agentId: 'a1', agentType: 'pilot:typescript-reviewer', by: 'p1' },
  ]);
});

test("an agent's push is a fact, however it is spelled, and other commands are not", async function (t) {
  const facts = await stubDeck(t);
  const pushes = ['git push -q', 'git -C "../a b" push origin HEAD', 'npm test && git push -u origin x', 'git -c x.y=z push'];
  for (const command of pushes) await runFacts.run(shell(command));
  await runFacts.run(shell('git push', { tool_name: 'PowerShell' }));
  for (const command of ['git status', 'git stash push', 'echo pushing', 'git log; ls push']) await runFacts.run(shell(command));
  await runFacts.run(shell('git push', { agent_id: undefined }));
  await runFacts.run({});
  assert.strictEqual(facts.length, 5);
  assert.deepStrictEqual(facts[0], { cwd: REPO, kind: 'pushed', agentId: 'a1', agentType: 'pilot:pilot-implementer' });
});

test('a stop is a fact for every agent, and the hook prints nothing', async function (t) {
  const facts = await stubDeck(t);
  await subagentStop.main(Readable.from([JSON.stringify({ hook_event_name: 'SubagentStop', cwd: REPO, agent_id: 'a1', agent_type: 'pilot:pilot-implementer' })]));
  await subagentStop.main(Readable.from(['{']));
  assert.deepStrictEqual(facts, [{ cwd: REPO, kind: 'stopped', agentId: 'a1', agentType: 'pilot:pilot-implementer' }]);
});

test('no deck, no harm, and the lane is on the PostToolUse table', async function (t) {
  await stubDeck(t);
  process.env.PILOT_DECK_PORT = '1';
  assert.strictEqual(await runFacts.run(agentCall()), null);
  assert.strictEqual(await runFacts.stopped({ cwd: REPO, agent_id: 'a1', agent_type: 'x' }), null);
  assert.ok(MODULES.some(function (entry) { return entry.file === './run-facts.js'; }));
});
