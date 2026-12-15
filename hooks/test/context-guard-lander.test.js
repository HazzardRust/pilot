#!/usr/bin/env node
/**
 * standing-lander S5 (spec 4, A6, L4): the headless lander the deck starts with
 * `PILOT_LANDER=1` is told at its hard mark to post one `crew-handoff` for the
 * gate2 in hand and end its turn, never the pilot's hand-off; the pilot's path is
 * unchanged. Through `post-tool.js` with a scratch HOME and no deck answering
 * (`PILOT_DECK_PORT=1`), so there is no registered run and nothing reaches 4321.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const postTool = require('../post-tool.js');
const { landerAdvice } = require('../lib/guard-advice.js');

const REPO = path.join(os.tmpdir(), 'pilot-s5-lander-repo');
const HARD = 270000; // past the flat 260,000 hard mark
const ADVISORY = 230000; // past the 225,000 advisory, under the hard mark

/** A temp dir and `vars` for one test, both undone after it: a value of `DIR` is the dir, undefined deletes. */
const DIR = Symbol('dir');
function scratchEnv(t, vars) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-s5-lander-'));
  const before = {};
  for (const name of Object.keys(vars)) {
    before[name] = process.env[name];
    if (vars[name] === undefined) delete process.env[name];
    else process.env[name] = vars[name] === DIR ? dir : vars[name];
  }
  t.after(function () {
    for (const name of Object.keys(before)) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

/** A scratch HOME, no deck answering (no registered run) and `PILOT_LANDER` as given. */
function scratch(t, lander) {
  const home = scratchEnv(t, { HOME: DIR, USERPROFILE: DIR, PILOT_DECK_PORT: '1', PILOT_LANDER: lander });
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  return home;
}

/** A top-level session (no `agent_id`) whose status line wrote `tokens` for REPO. */
function sessionAt(home, tokens) {
  const entry = { ctx: 5, tokens: tokens, window: 1000000, at: new Date().toISOString(), session_id: 'sess-lander' };
  fs.writeFileSync(path.join(home, '.claude', 'context-usage-state.json'),
    JSON.stringify({ ctx: 5, session_id: 'sess-lander', decks: { [REPO]: entry } }), 'utf8');
  return { hook_event_name: 'PostToolUse', session_id: 'sess-lander', cwd: REPO, tool_name: 'Bash' };
}

async function said(input) {
  const out = await postTool.runModules(input, [{ file: './context-size-guard.js' }]);
  if (!out) return null;
  out.commit();
  return JSON.stringify(out.payload);
}

/** `text` as it appears inside a JSON string. */
const inJson = function (text) { return JSON.stringify(text).slice(1, -1); };

test('a lander at the hard mark is told to hand off as a lander', async function (t) {
  const home = scratch(t, '1');
  const out = await said(sessionAt(home, HARD));
  assert.ok(out, 'the crossing is said');
  assert.ok(out.includes(inJson(landerAdvice('hard'))), 'the lander\'s hard text: ' + out);
  assert.doesNotMatch(out, /pilot handoff/);
  assert.doesNotMatch(out, /SendMessage/);
  assert.doesNotMatch(out, /Wrap up now/, 'not the off-deck words a missing run would give');
  assert.strictEqual(await said(sessionAt(home, HARD)), null, 'said once');
});

test('a lander at the advisory is told what is coming, and nothing under it', async function (t) {
  const home = scratch(t, '1');
  assert.strictEqual(await said(sessionAt(home, 50000)), null, 'no work lane for the lander');
  const out = await said(sessionAt(home, ADVISORY));
  assert.ok(out && out.includes(inJson(landerAdvice('advisory'))), 'the lander\'s advisory: ' + out);
  assert.doesNotMatch(out, /pilot handoff/);
});

test('the pilot\'s path is unchanged', async function (t) {
  for (const value of [undefined, '0', 'true']) {
    await t.test('PILOT_LANDER=' + value, async function (t2) {
      const home = scratch(t2, value);
      const out = await said(sessionAt(home, HARD));
      assert.ok(out, 'the crossing is said');
      assert.ok(!out.includes(inJson(landerAdvice('hard'))), 'not the lander\'s text');
      assert.match(out, /Wrap up now, in this order/, 'today\'s top-level text with no run: ' + out);
    });
  }
});

test('a subagent under the lander\'s env is not the lander', async function (t) {
  const home = scratch(t, '1');
  // Its own transcript, where the harness puts it, past the hard mark.
  const dir = path.join(home, 'projects', 'x', 'sess-lander', 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  const usage = { input_tokens: 2, cache_creation_input_tokens: 1000, cache_read_input_tokens: HARD - 1002, output_tokens: 9 };
  fs.writeFileSync(path.join(dir, 'agent-aCREW1.jsonl'), JSON.stringify({
    type: 'assistant', agentId: 'aCREW1', message: { role: 'assistant', model: 'claude-fable-5', content: [], usage: usage },
  }) + '\n', 'utf8');
  const input = Object.assign(sessionAt(home, 1000), {
    agent_id: 'aCREW1', agent_type: 'pilot:pilot-implementer',
    transcript_path: path.join(home, 'projects', 'x', 'sess-lander.jsonl'),
  });
  const out = await said(input);
  assert.ok(out, 'its crossing is said');
  assert.ok(!out.includes(inJson(landerAdvice('hard'))), 'not the lander\'s text');
  assert.match(out, /Wrap up now, in this order/, 'the words any agent off the deck gets: ' + out);
});

test('the successor is briefed with the hand-off', async function (t) {
  scratchEnv(t, { PILOT_DECK_DIR: DIR }); // importing the deck's modules touches no real store
  const { landerBrief } = await import('../../deck/lander.mjs');
  const { authorKind } = await import('../../deck/items.mjs');

  const text = landerAdvice('hard');
  const kind = /`kind: "([^"]+)"`/.exec(text);
  const author = /`author: "([^"]+)"`/.exec(text);
  assert.ok(kind && author, 'the text names the kind and author to post with: ' + text);
  assert.doesNotMatch(text, /`ticket:`/, 'no ticket: a ticketed crew-handoff reads as a co-pilot owed a successor');
  assert.match(text, /`repo:`/);

  // The body's three lines, gate2 id first.
  const gate2 = text.indexOf('`Gate2: ');
  const committed = text.indexOf('`Committed: ');
  const next = text.indexOf('`Next: ');
  assert.ok(gate2 !== -1 && gate2 < committed && committed < next, 'gate2 id, what is committed, the next op');

  // An item posted the way the text says is the one the deck's next start briefs.
  const item = { id: 'itm_0123456789ab', kind: kind[1], author: authorKind(author[1]), repo: REPO, state: 'open' };
  const brief = landerBrief([item], REPO);
  assert.match(brief, /Pick up your crew hand-off first: itm_0123456789ab\./);
});
