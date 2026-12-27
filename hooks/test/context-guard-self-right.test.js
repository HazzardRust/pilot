#!/usr/bin/env node
/**
 * self-right S5 (spec 3): the headless agent the deck starts with `PILOT_SELF_RIGHT_AGENT=1` is told at its hard mark to
 * save and end its turn, in words of its own, and its stop is never held. The lander's and the pilot's words are pinned
 * in context-guard-lander.test.js. Through `post-tool.js` with a scratch HOME and no deck answering, never 4321.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const deck = require('../lib/deck.js');
const postTool = require('../post-tool.js');
const stopGate = require('../stop-gate.js');
const { landerAdvice, selfRightAdvice } = require('../lib/guard-advice.js');

const REPO = path.join(os.tmpdir(), 'pilot-s5-self-right-repo');

/** Set `vars` for one test, undone after it; undefined deletes. */
function withEnv(t, vars) {
  const before = {};
  for (const name of Object.keys(vars)) {
    before[name] = process.env[name];
    if (vars[name] === undefined) delete process.env[name];
    else process.env[name] = vars[name];
  }
  t.after(function () {
    for (const name of Object.keys(before)) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  });
}

/** A `-p` session's tool call: no status line, so its count is its own transcript's last. */
function callAt(home, tokens) {
  const transcript = path.join(home, 'sess-right.jsonl');
  const usage = { input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: tokens - 2, output_tokens: 9 };
  fs.writeFileSync(transcript, JSON.stringify({ type: 'assistant', message: { role: 'assistant', model: 'claude-opus-5-6', content: [], usage: usage } }) + '\n');
  return { hook_event_name: 'PostToolUse', session_id: 'sess-right', transcript_path: transcript, cwd: REPO, tool_name: 'Bash' };
}

async function said(input) {
  const out = await postTool.runModules(input, [{ file: './context-size-guard.js' }]);
  if (!out) return null;
  out.commit();
  return JSON.stringify(out.payload);
}

const inJson = function (text) { return JSON.stringify(text).slice(1, -1); };

test('the agent is told to save and stop', async function (t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-s5-self-right-'));
  t.after(function () { fs.rmSync(home, { recursive: true, force: true }); });
  withEnv(t, { HOME: home, USERPROFILE: home, PILOT_DECK_PORT: '1', PILOT_LANDER: undefined, PILOT_SELF_RIGHT_AGENT: '1' });

  assert.strictEqual(await said(callAt(home, 50000)), null, 'nothing under the marks');
  const advisory = await said(callAt(home, 230000));
  assert.ok(advisory && advisory.includes(inJson(selfRightAdvice('advisory'))), advisory);
  const hard = await said(callAt(home, 270000));
  assert.ok(hard && hard.includes(inJson(selfRightAdvice('hard'))), hard);
  assert.ok(selfRightAdvice('hard').includes('`pilot self-right work save "<message>"`'));
  assert.doesNotMatch(hard, /pilot handoff|SendMessage|crew-handoff|Wrap up now/, 'nothing it has no tool for');
  assert.ok(!hard.includes(inJson(landerAdvice('hard'))));
  assert.strictEqual(await said(callAt(home, 270000)), null, 'said once');
});

test('its stop is never held', async function (t) {
  await import('../../deck/test/no-open.mjs');
  const utils = await import('../../deck/testUtils.mjs');
  const base = await utils.deckOnAPort(t);
  withEnv(t, { PILOT_DECK_PORT: new URL(base).port, CLAUDE_PROJECT_DIR: undefined, PILOT_LANDER: undefined, PILOT_SELF_RIGHT_AGENT: undefined });
  // What holds an idle pilot: fresh activity in its repository and a session on the deck.
  const repo = path.resolve('D:/work/self-right-idle');
  utils.postStored({ kind: 'question', title: 'Which store?', body: 'A or B', repo: repo, postedAt: new Date().toISOString() });
  const session = '0123a0b2-0000-4000-8000-0000000005b2';
  deck.startState(session, 0);
  const stop = { session_id: session, cwd: repo, hook_event_name: 'Stop', stop_hook_active: false };

  assert.strictEqual((await stopGate.run(stop)).decision, 'block', 'the pilot is held');
  process.env.PILOT_SELF_RIGHT_AGENT = '1';
  assert.strictEqual(await stopGate.run(stop), null);
});
