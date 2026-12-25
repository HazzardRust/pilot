#!/usr/bin/env node
/**
 * Tests for the usage pair (statusline writer + alert reader).
 *
 * Run with: node --test claude/hooks/test/context-usage.test.js
 *
 * The alert hook resolves its paths from os.homedir() at require time, so the
 * tests spawn real child processes with HOME/USERPROFILE pointed at a scratch
 * directory. That is also the only honest way to test the duplicate-warning
 * race: it is a race between processes.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ALERT = path.join(__dirname, '..', 'context-usage-alert.js');
const STATUSLINE = path.join(__dirname, '..', 'context-usage-statusline.js');
const statusline = require('../context-usage-statusline.js');
const alert = require('../context-usage-alert.js');

const { usageLine, lineText } = require('../lib/usage-line.js');

/** A printed line without its colours. */
function plain(line) {
  return line.replace(/\u001b\[[0-9;]*m/g, '');
}

function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxusage-'));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  return home;
}

/**
 * The store pointed at a scratch deck for the length of one call, and put back. The home is the deck's own
 * scratch home too, as `runStatusline` gives the hook: a stored `@home/` path names the same dir to both.
 */
async function withDeckDir(dir, run) {
  const previous = { PILOT_DECK_DIR: process.env.PILOT_DECK_DIR, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  const home = path.dirname(path.dirname(dir));
  Object.assign(process.env, { PILOT_DECK_DIR: dir, HOME: home, USERPROFILE: home });
  try {
    return await run();
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/** The scratch home's deck store: where `alerts.json` is looked for, never `~/.claude/pilot`. */
function deckDirOf(home) {
  return path.join(home, '.claude', 'pilot');
}

function seedAlerts(home, text) {
  fs.mkdirSync(deckDirOf(home), { recursive: true });
  fs.writeFileSync(path.join(deckDirOf(home), 'alerts.json'), text, 'utf8');
}

function seedState(home, state) {
  fs.writeFileSync(
    path.join(home, '.claude', 'context-usage-state.json'),
    JSON.stringify(state),
    'utf8'
  );
}

// Spawns the alert hook the way the harness does. sessionId defaults to a
// fixed value so the existing tests all speak as one session, which is what
// they were written to assert. agentId defaults to undefined, i.e. a
// main-thread call rather than a subagent's.
function runAlert(home, sessionId, agentId) {
  return new Promise(function (resolve, reject) {
    const child = spawn(process.execPath, [ALERT], {
      env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home, PILOT_DECK_DIR: deckDirOf(home) }),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', function (c) { out += c; });
    child.stderr.on('data', function (c) { err += c; });
    child.on('error', reject);
    child.on('close', function (code) {
      resolve({ out: out.trim(), err: err.trim(), code: code });
    });
    const payload = {
      hook_event_name: 'PostToolUse',
      session_id: sessionId === undefined ? 'session-a' : sessionId,
      tool_name: 'Read',
      tool_input: {},
      tool_response: {},
    };
    if (agentId !== undefined) payload.agent_id = agentId;
    child.stdin.end(JSON.stringify(payload));
  });
}

// Same spawn, but for the SessionStart event: a fresh session's very first
// hook call, before it has made any tool call at all. source defaults to
// 'startup'; the hook does not read it, but real payloads always carry one.
function runSessionStart(home, sessionId, source) {
  return new Promise(function (resolve, reject) {
    const child = spawn(process.execPath, [ALERT], {
      env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home, PILOT_DECK_DIR: deckDirOf(home) }),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', function (c) { out += c; });
    child.stderr.on('data', function (c) { err += c; });
    child.on('error', reject);
    child.on('close', function (code) {
      resolve({ out: out.trim(), err: err.trim(), code: code });
    });
    child.stdin.end(JSON.stringify({
      hook_event_name: 'SessionStart',
      session_id: sessionId === undefined ? 'session-a' : sessionId,
      source: source === undefined ? 'startup' : source,
    }));
  });
}

test('a high session limit warns, and says so in both channels', async function () {
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 91.4, resetsAt: null }, weekly: null });

  const r = await runAlert(home);
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.err, '');

  const payload = JSON.parse(r.out);
  assert.match(payload.systemMessage, /Session/);
  assert.match(payload.systemMessage, /91%/);
  // additionalContext is what actually reaches the agent mid-ticket, which is the
  // whole point: it needs to wrap up rather than be cut off.
  assert.match(payload.hookSpecificOutput.additionalContext, /wrap|Wrap/);
  assert.strictEqual(payload.hookSpecificOutput.hookEventName, 'PostToolUse');
});

test('context usage alone never warns, however high it climbs', async function () {
  const home = makeHome();
  // Filling the context window means "compact", which the harness does itself.
  seedState(home, { ctx: 99, session: { pct: 12, resetsAt: null }, weekly: { pct: 30, resetsAt: null } });
  assert.strictEqual((await runAlert(home)).out, '');
});

test('a crossing is announced once, not once per parallel tool call', async function () {
  // The hook has no matcher, so a turn issuing eight tool calls spawns eight of
  // these at the same instant. Repeated because a race passes by luck once.
  const counts = [];
  for (let trial = 0; trial < 10; trial++) {
    const home = makeHome();
    seedState(home, { ctx: 20, session: { pct: 92, resetsAt: 4102444800 + trial }, weekly: null });

    const results = await Promise.all([
      runAlert(home), runAlert(home), runAlert(home), runAlert(home),
      runAlert(home), runAlert(home), runAlert(home), runAlert(home),
    ]);
    counts.push(results.filter(function (r) { return r.out.length > 0; }).length);
  }
  assert.deepStrictEqual(
    counts.filter(function (n) { return n !== 1; }), [],
    'each trial must announce exactly once; got ' + counts.join(',')
  );
});

test('a crossing already announced stays quiet afterwards', async function () {
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 92, resetsAt: 4102444800 }, weekly: null });

  assert.notStrictEqual((await runAlert(home)).out, '');
  assert.strictEqual((await runAlert(home)).out, '', 'repeating it is just noise');
  assert.strictEqual((await runAlert(home)).out, '');
});

test('the window resetting lets the next crossing warn again', async function () {
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 92, resetsAt: 4102444800 }, weekly: null });
  assert.notStrictEqual((await runAlert(home)).out, '');

  // A new window is a new resets_at, which is the whole re-arm mechanism.
  seedState(home, { ctx: 20, session: { pct: 91, resetsAt: 4102462800 }, weekly: null });
  assert.notStrictEqual((await runAlert(home)).out, '', 'a new window must be able to warn');
});

test('passing 95 warns once, without a 90 trailer behind it', async function () {
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 96.2, resetsAt: 4102444800 }, weekly: null });

  const first = await runAlert(home);
  assert.match(JSON.parse(first.out).systemMessage, /96%/);
  assert.match(JSON.parse(first.out).hookSpecificOutput.additionalContext, /Wrap up now/);
  assert.strictEqual((await runAlert(home)).out, '', '90 must not follow 95 for one crossing');
});

test('climbing from 90 to 95 in one window warns again, exactly once', async function () {
  // The only path that takes two claims: the 90 claim is already held from the
  // earlier warning, so winning 95 has to depend on the 95 claim alone.
  for (let trial = 0; trial < 5; trial++) {
    const home = makeHome();
    const resetsAt = 4102444800 + trial;
    seedState(home, { ctx: 20, session: { pct: 91, resetsAt: resetsAt }, weekly: null });
    assert.match(JSON.parse((await runAlert(home)).out).systemMessage, /91%/);

    seedState(home, { ctx: 20, session: { pct: 96, resetsAt: resetsAt }, weekly: null });
    const results = await Promise.all([
      runAlert(home), runAlert(home), runAlert(home), runAlert(home),
      runAlert(home), runAlert(home), runAlert(home), runAlert(home),
    ]);
    const announced = results.filter(function (r) { return r.out.length > 0; });
    assert.strictEqual(announced.length, 1, 'trial ' + trial + ' announced ' + announced.length);
    assert.match(JSON.parse(announced[0].out).systemMessage, /96%/);
  }
});

test('both limits crossing at once produce one message naming both', async function () {
  const home = makeHome();
  seedState(home, {
    ctx: 20,
    session: { pct: 91, resetsAt: 4102444800 },
    weekly: { pct: 96, resetsAt: 4102844800 },
  });

  const msg = JSON.parse((await runAlert(home)).out).systemMessage;
  assert.match(msg, /Session/);
  assert.match(msg, /Weekly/);
  assert.strictEqual((await runAlert(home)).out, '');
});

test('the tracks are independent of one another', async function () {
  const home = makeHome();
  seedState(home, {
    ctx: 20,
    session: { pct: 91, resetsAt: 4102444800 },
    weekly: { pct: 96, resetsAt: 4102844800 },
  });
  assert.notStrictEqual((await runAlert(home)).out, '');

  // The session window rolled over; the weekly one did not, and its warning has
  // already been given.
  seedState(home, {
    ctx: 20,
    session: { pct: 91, resetsAt: 4102462800 },
    weekly: { pct: 96, resetsAt: 4102844800 },
  });
  const msg = JSON.parse((await runAlert(home)).out).systemMessage;
  assert.match(msg, /Session/);
  assert.doesNotMatch(msg, /Weekly/);
});

test('weekly 92 alerts nothing, 95 alerts', async function () {
  const quiet = makeHome();
  seedState(quiet, { ctx: 20, session: null, weekly: { pct: 92, resetsAt: 4102844800 } });
  assert.strictEqual((await runAlert(quiet)).out, '', 'the weekly track has no 90 band');

  const loud = makeHome();
  seedState(loud, { ctx: 20, session: null, weekly: { pct: 95, resetsAt: 4102844800 } });
  assert.match(JSON.parse((await runAlert(loud)).out).systemMessage, /Weekly usage is at 95%/);
  assert.strictEqual(alert.band(92, 'weekly'), 0);
  assert.strictEqual(alert.band(95, 'weekly'), 95);
});

test('session 90 still alerts', async function () {
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 90, resetsAt: 4102444800 }, weekly: null });
  assert.match(JSON.parse((await runAlert(home)).out).systemMessage, /Session usage \(5h\) is at 90%/);
  assert.strictEqual(alert.band(90, 'session'), 90);
  assert.strictEqual(alert.band(95, 'session'), 95);
});

test('weekly off in alerts.json: 96 alerts nothing; the session track is unaffected', async function () {
  const home = makeHome();
  seedAlerts(home, JSON.stringify({ weekly: false }));
  seedState(home, { ctx: 20, session: null, weekly: { pct: 96, resetsAt: 4102844800 } });
  assert.strictEqual((await runAlert(home)).out, '', 'switched off, the weekly track is silent');

  seedState(home, {
    ctx: 20,
    session: { pct: 91, resetsAt: 4102444800 },
    weekly: { pct: 96, resetsAt: 4102844800 },
  });
  const msg = JSON.parse((await runAlert(home)).out).systemMessage;
  assert.match(msg, /Session/);
  assert.doesNotMatch(msg, /Weekly/);
});

test('the switch written by the deck is the one the hook reads: weekly off, 96 is silent', async function () {
  const home = makeHome();
  const { setAlertSwitch } = await import(
    require('node:url').pathToFileURL(path.join(__dirname, '..', '..', 'deck', 'alert-switch.mjs')).href
  );
  await withDeckDir(deckDirOf(home), function () {
    setAlertSwitch({ weekly: false });
  });
  seedState(home, { ctx: 20, session: null, weekly: { pct: 96, resetsAt: 4102844800 } });
  assert.strictEqual((await runAlert(home)).out, '');
});

test('an absent or corrupt alerts.json means on', async function () {
  const absent = makeHome();
  seedState(absent, { ctx: 20, session: null, weekly: { pct: 96, resetsAt: 4102844800 } });
  assert.match(JSON.parse((await runAlert(absent)).out).systemMessage, /Weekly/);

  for (const text of ['{ not json', JSON.stringify({ weekly: 'off' }), 'null']) {
    const corrupt = makeHome();
    seedAlerts(corrupt, text);
    seedState(corrupt, { ctx: 20, session: null, weekly: { pct: 96, resetsAt: 4102844800 } });
    const r = await runAlert(corrupt);
    assert.strictEqual(r.code, 0);
    assert.match(JSON.parse(r.out).systemMessage, /Weekly/, 'unreadable ' + text + ' reads as on');
  }
});

test('a missing, unreadable, or limitless state file is silent, not fatal', async function () {
  const empty = makeHome();
  assert.strictEqual((await runAlert(empty)).out, '');
  assert.strictEqual((await runAlert(empty)).code, 0);

  const corrupt = makeHome();
  fs.writeFileSync(path.join(corrupt, '.claude', 'context-usage-state.json'), '{ not json', 'utf8');
  const r = await runAlert(corrupt);
  assert.strictEqual(r.out, '');
  assert.strictEqual(r.code, 0, 'a corrupt state file must never break a tool call');

  // What an older statusline, or a session with no rate_limits block, leaves.
  const ctxOnly = makeHome();
  seedState(ctxOnly, { ctx: 97, session: null, weekly: null });
  assert.strictEqual((await runAlert(ctxOnly)).out, '');
});

test('a warning the harness never received is not marked as delivered', async function () {
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 91, resetsAt: 4102444800 }, weekly: null });

  // The reader goes away mid-write. Losing the warning entirely is the one
  // failure that matters here, so the claim has to come back.
  const exit = await new Promise(function (resolve, reject) {
    const child = spawn(process.execPath, [ALERT], {
      env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home, PILOT_DECK_DIR: deckDirOf(home) }),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let err = '';
    child.stderr.on('data', function (c) { err += c; });
    child.on('error', reject);
    child.on('close', function (code) { resolve({ code: code, err: err.trim() }); });
    child.stdout.destroy();
    child.stdin.end('{"hook_event_name":"PostToolUse","tool_name":"Read"}');
  });
  assert.strictEqual(exit.code, 0, 'a dropped reader must not make the hook fail');
  assert.strictEqual(exit.err, '');

  assert.notStrictEqual((await runAlert(home)).out, '', 'the next tool call must still warn');
});

test('each concurrent subagent under one session gets its own warning', async function () {
  // Orchestration routinely runs several subagents at once under one
  // top-level session_id. Each subagent's tool call carries a distinct
  // agent_id; the main thread's calls carry none. Every one of them is
  // spending the same account-wide budget and needs to be told once, not
  // just whichever agent's tool call happens to land first.
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 92, resetsAt: 4102444800 }, weekly: null });

  const results = await Promise.all([
    runAlert(home, 'session-a', 'agent-1'),
    runAlert(home, 'session-a', 'agent-2'),
    runAlert(home, 'session-a', 'agent-3'),
    runAlert(home, 'session-a'), // the main thread, no agent_id
  ]);
  assert.strictEqual(
    results.filter(function (r) { return r.out.length > 0; }).length,
    4,
    'every concurrent agent under the session must be warned once'
  );

  // Once warned, that same agent stays quiet on the next call for the same
  // crossing, exactly like the single-agent case.
  const repeat = await runAlert(home, 'session-a', 'agent-1');
  assert.strictEqual(repeat.out, '');
});

test('a brand-new session is warned at SessionStart, before any tool call', async function () {
  // The whole point: a resumed session still carries an earlier warning in
  // its own transcript, but a genuinely fresh session has no memory of one.
  // Without a SessionStart check it would run blind until its first tool
  // call landed on PostToolUse.
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 93, resetsAt: 4102444800 }, weekly: null });

  const r = await runSessionStart(home);
  assert.strictEqual(r.code, 0);
  const payload = JSON.parse(r.out);
  assert.match(payload.systemMessage, /93%/);
  assert.strictEqual(payload.hookSpecificOutput.hookEventName, 'SessionStart');
});

test('SessionStart and PostToolUse share one claim, so the crossing is announced only once per session', async function () {
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 93, resetsAt: 4102444800 }, weekly: null });

  assert.notStrictEqual((await runSessionStart(home, 'session-a')).out, '');
  // The same session's first tool call finds the crossing already claimed at
  // startup and says nothing further about it.
  assert.strictEqual((await runAlert(home, 'session-a')).out, '');

  // The reverse also holds: a crossing already announced via a tool call
  // does not get repeated when SessionStart is checked again (e.g. after a
  // compaction, which also fires SessionStart on the same session).
  const other = makeHome();
  seedState(other, { ctx: 20, session: { pct: 93, resetsAt: 4102444801 }, weekly: null });
  assert.notStrictEqual((await runAlert(other, 'session-b')).out, '');
  assert.strictEqual((await runSessionStart(other, 'session-b')).out, '');
});

test('a resumed session with a crossing it has not seen yet still gets warned', async function () {
  // SessionStart fires with source 'resume' too. The hook does not special
  // case it: whether this exact session has already claimed this exact
  // crossing is what decides, not how the session began.
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 96, resetsAt: 4102444800 }, weekly: null });
  const r = await runSessionStart(home, 'session-a', 'resume');
  assert.match(JSON.parse(r.out).systemMessage, /96%/);
});

// ---------------------------------------------------------------------------
// The statusline
// ---------------------------------------------------------------------------

test('plan limits are read from the rate_limits block', function () {
  // Shape per the Claude Code binary; resets_at is unix epoch SECONDS.
  const limits = statusline.readLimits({
    rate_limits: {
      five_hour: { used_percentage: 42.5, resets_at: 4102444800 },
      seven_day: { used_percentage: 91.2, resets_at: 4102844800 },
    },
  });
  assert.deepStrictEqual(limits.session, { pct: 42.5, resetsAt: 4102444800 });
  assert.deepStrictEqual(limits.weekly, { pct: 91.2, resetsAt: 4102844800 });

  // The block is absent on some auth modes and before the first API response.
  const none = statusline.readLimits({ context_window: { used_percentage: 50 } });
  assert.strictEqual(none.session, null);
  assert.strictEqual(none.weekly, null);
});

// Spawns the status line the way settings.json does: a bare node process with
// the payload on stdin. `raw` is written as bytes, so a test can put in front
// of it exactly what a shell would.
function runStatusline(home, raw) {
  return new Promise(function (resolve, reject) {
    const child = spawn(process.execPath, [STATUSLINE], {
      env: Object.assign({}, process.env, {
        HOME: home,
        USERPROFILE: home,
        PILOT_DECK_DIR: path.join(home, '.claude', 'pilot'),
      }),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', function (c) { out += c; });
    child.stderr.on('data', function (c) { err += c; });
    child.on('error', reject);
    child.on('close', function (code) {
      resolve({ out: out.trim(), err: err.trim(), code: code });
    });
    child.stdin.end(raw);
  });
}

const SAMPLE_PAYLOAD = {
  model: { display_name: 'Opus 5' },
  workspace: { current_dir: 'C:/somewhere/repo' },
  context_window: { total_input_tokens: 40_000, context_window_size: 200_000 },
  rate_limits: {
    five_hour: { used_percentage: 51, resets_at: 4134744400 },
    seven_day: { used_percentage: 40, resets_at: 4135224400 },
  },
};

test('a payload piped in by hand, byte-order mark and all, still renders every reading', async function () {
  // Windows PowerShell puts a UTF-8 BOM in front of anything it pipes to a
  // native process, and PowerShell is the shell this package is developed and
  // installed on. The harness itself never sends one — but the slice is
  // verified by rendering the line by hand, and a render by hand goes through a
  // shell. JSON.parse throws on a leading BOM, and every reading would then be
  // silently gone.
  const home = makeHome();

  const payload = Object.assign({}, SAMPLE_PAYLOAD, {
    context_window: Object.assign({}, SAMPLE_PAYLOAD.context_window, {
      current_usage: { input_tokens: 2, cache_creation_input_tokens: 38998, cache_read_input_tokens: 1000 },
    }),
  });
  const withBom = await runStatusline(home, '\uFEFF' + JSON.stringify(payload));
  assert.strictEqual(withBom.code, 0);
  assert.strictEqual(withBom.err, '');
  assert.match(plain(withBom.out), /^ctx 24% 40k tok - ses 51% \d+d \d+h - wk 40% \d+d \d+h$/);

  // And the same payload without one renders identically, so the strip is a
  // strip and not a reformat.
  const without = await runStatusline(home, JSON.stringify(payload));
  assert.strictEqual(without.out, withBom.out);
});

test('an unreadable payload and state file print three unknowns', async function () {
  const home = makeHome();
  const unknown = 'ctx unknown - ses unknown - wk unknown';

  for (const payload of ['not json at all', 'null', '']) {
    const r = await runStatusline(home, payload);
    assert.strictEqual(r.code, 0);
    assert.strictEqual(r.err, '');
    assert.strictEqual(plain(r.out), unknown, 'for ' + JSON.stringify(payload));
  }

  fs.writeFileSync(path.join(home, '.claude', 'context-usage-state.json'), '{ not json', 'utf8');
  assert.strictEqual(plain((await runStatusline(home, 'not json at all')).out), unknown);
});

test('the context reading is taken from the payload, or derived, or left unknown', function () {
  // The percentage the harness sends when it has one. Nothing is derived while
  // a figure is on the payload, so a harness that changes its own arithmetic
  // still wins over ours.
  assert.strictEqual(
    statusline.computePercentage({
      context_window: { used_percentage: 63.5, total_input_tokens: 1, context_window_size: 100 },
    }),
    63.5
  );

  // Older builds send the two token figures and no percentage.
  assert.strictEqual(
    statusline.computePercentage({
      context_window: { total_input_tokens: 40_000, context_window_size: 200_000 },
    }),
    20
  );

  // Unknown is null, never zero: a zero would render "ctx 0%" and read as an
  // empty context rather than as no reading at all.
  assert.strictEqual(statusline.computePercentage({}), null, 'no context_window block');
  assert.strictEqual(statusline.computePercentage(undefined), null, 'no payload at all');
  assert.strictEqual(
    statusline.computePercentage({ context_window: {} }),
    null,
    'a block with neither a percentage nor both token figures'
  );
  assert.strictEqual(
    statusline.computePercentage({ context_window: { total_input_tokens: 40_000 } }),
    null,
    'tokens used with no window size to divide by'
  );
  assert.strictEqual(
    statusline.computePercentage({
      context_window: { total_input_tokens: 40_000, context_window_size: 0 },
    }),
    null,
    'a zero window size is a missing reading, not a division by zero'
  );
  assert.strictEqual(
    statusline.computePercentage({ context_window: { used_percentage: '63.5' } }),
    null,
    'a percentage sent as a string is not a number we will render'
  );
});

test('an unknown reading keeps the last one rather than erasing it', function () {
  const prev = { ctx: 40, session: { pct: 93, resetsAt: 4102444900 }, weekly: null };
  const next = statusline.buildState(prev, null, { session: null, weekly: null });
  assert.deepStrictEqual(next.session, { pct: 93, resetsAt: 4102444900 });
  assert.strictEqual(next.ctx, 40);
});

/**
 * This machine regularly runs several Claude sessions at once and they all
 * write this one file, so a `ctx` figure in it is only some session's if that
 * session is named beside it. The context-size guard reads that figure as the
 * main session's own reading, and without the name it can be another
 * instance's — which is how a session gets told to compact on the strength of
 * somebody else's window.
 */
test('the snapshot records which session wrote it', function () {
  const limits = { session: null, weekly: null };

  assert.strictEqual(statusline.buildState({}, 40, limits, 'sess-a').session_id, 'sess-a');

  const previous = { ctx: 12, session: null, weekly: null, session_id: 'sess-a' };
  assert.strictEqual(
    statusline.buildState(previous, 41, limits, 'sess-b').session_id,
    'sess-b',
    'the writer is whoever wrote it last, never inherited'
  );
  assert.strictEqual(
    statusline.buildState(previous, 41, limits, undefined).session_id,
    null,
    'and a refresh that carried no id records none, rather than the last one'
  );
});

test("the session id the harness sends is the one that reaches the file", async function () {
  const home = makeHome();
  const payload = Object.assign({ session_id: 'sess-from-the-harness' }, SAMPLE_PAYLOAD);

  const rendered = await runStatusline(home, JSON.stringify(payload));
  assert.strictEqual(rendered.err, '');

  const written = JSON.parse(
    fs.readFileSync(path.join(home, '.claude', 'context-usage-state.json'), 'utf8')
  );
  assert.strictEqual(written.session_id, 'sess-from-the-harness');
  assert.strictEqual(written.ctx, 20, 'and the reading it identifies is still written');
});

// ---------------------------------------------------------------------------
// One file, one entry per directory (spec 31, L31)
//
// The top level of this file is one session's — whichever status line refreshed
// last — and that is what put another deck's percentage on every tab. The map
// below is the fix, and it is strictly additive: the top-level keys stay exactly
// as they are, because `context-size-guard.js` reads them and belongs to two
// other slices.
// ---------------------------------------------------------------------------

/**
 * The deck's own reader, which is ESM and which the status line deliberately
 * does not import: a test is the one place
 * the writer's spelling of a directory and the reader's may meet, and seeding
 * the file by hand would only prove the hook agrees with itself.
 */
const USAGE_URL = require('node:url').pathToFileURL(
  path.join(__dirname, '..', '..', 'deck', 'usage.mjs')
).href;

/** That reader's ctx detail (null is unknown), pointed at one scratch home's state file for the length of a call. */
async function ctxDetailIn(home, deckDir) {
  // The home's own store too: the reader asks it whose runs are in the folder, and an unreadable
  // store (the real one, refused under `node --test`) is no reading (status-line-truth S2).
  const previous = { PILOT_USAGE_FILE: process.env.PILOT_USAGE_FILE, PILOT_DECK_DIR: process.env.PILOT_DECK_DIR };
  process.env.PILOT_USAGE_FILE = path.join(home, '.claude', 'context-usage-state.json');
  process.env.PILOT_DECK_DIR = path.join(home, '.claude', 'pilot');
  try {
    const { readUsage } = await import(USAGE_URL);
    return readUsage(deckDir).line.find((segment) => segment.key === 'ctx').detail;
  } finally {
    for (const name of Object.keys(previous)) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
}

const HOUR_MS = 60 * 60 * 1000;
const NO_LIMITS = { session: null, weekly: null };

test('the reading is written under this session’s own directory as well as at the top', function () {
  const dir = path.join(os.tmpdir(), 'ctxusage-one');
  const next = statusline.buildState({}, 41, NO_LIMITS, 'sess-a', dir);

  const entries = Object.entries(next.decks);
  assert.strictEqual(entries.length, 1, 'one directory reported, one entry');
  const entry = entries[0][1];
  assert.strictEqual(entry.ctx, 41, 'the entry is this session’s own reading');
  assert.ok(
    Date.now() - Date.parse(entry.at) < 5000,
    'and the time it was written, which is what bounds the file (L33)'
  );
});

test('the entry is filed under the session that wrote it, with its directory', function () {
  // The context-size guard tells two sessions in the same directory apart by
  // this key (status-line-truth L1): a fresh session after a hand-off must not
  // read a figure the session before it left behind as its own.
  const dir = path.join(os.tmpdir(), 'ctxusage-writer');
  const next = statusline.buildState({}, 41, NO_LIMITS, 'sess-a', dir);
  assert.deepStrictEqual(Object.keys(next.decks), ['sess-a']);
  assert.ok(next.decks['sess-a'].dir.endsWith('ctxusage-writer'));
});

test('a refresh with no session id writes no entry, since nobody could own it', function () {
  const dir = path.join(os.tmpdir(), 'ctxusage-no-writer');
  const next = statusline.buildState({}, 41, NO_LIMITS, undefined, dir);
  assert.deepStrictEqual(next.decks, {});
});

test('the top-level keys are exactly what they were before the map arrived', function () {
  // L31 in one assertion: the guard, which is another slice's file, reads
  // `ctx`, `session`, `weekly` and `session_id`, and this slice may add beside
  // them and must not touch them.
  const limits = { session: { pct: 47, resetsAt: 4102444900 }, weekly: { pct: 7, resetsAt: 4102445000 } };
  const next = statusline.buildState({ ctx: 12 }, 41, limits, 'sess-a', path.join(os.tmpdir(), 'x'));
  const top = Object.assign({}, next);
  delete top.decks;

  assert.deepStrictEqual(top, {
    ctx: 41,
    session: { pct: 47, resetsAt: 4102444900 },
    weekly: { pct: 7, resetsAt: 4102445000 },
    session_id: 'sess-a',
  });
  assert.ok(next.decks, 'and the map is beside them, not instead of them');
});

test('a second directory is added beside the first, and a refresh replaces only its own', function () {
  const one = path.join(os.tmpdir(), 'ctxusage-a');
  const two = path.join(os.tmpdir(), 'ctxusage-b');

  const first = statusline.buildState({}, 41, NO_LIMITS, 'sess-a', one);
  const both = statusline.buildState(first, 12, NO_LIMITS, 'sess-b', two);
  assert.strictEqual(Object.keys(both.decks).length, 2, 'two directories, two entries');

  const again = statusline.buildState(both, 44, NO_LIMITS, 'sess-a', one);
  const figures = Object.keys(again.decks).map(function (key) { return again.decks[key].ctx; });
  assert.deepStrictEqual(figures.sort(), [12, 44], 'one entry moved; the other is where it was');
});

test('an entry past the staleness window is gone after the next write, and one inside it stays', function () {
  // A11 and L33. The file is rewritten on every turn of every session on this
  // machine, so something has to bound it, and what it holds is liveness: a
  // session that finished yesterday has no figure worth showing.
  const stale = path.join(os.tmpdir(), 'ctxusage-yesterday');
  const recent = path.join(os.tmpdir(), 'ctxusage-lunch');
  const previous = { decks: {} };
  previous.decks[stale] = { ctx: 88, at: new Date(Date.now() - 13 * HOUR_MS).toISOString() };
  previous.decks[recent] = { ctx: 33, at: new Date(Date.now() - 11 * HOUR_MS).toISOString() };

  const kept = Object.keys(
    statusline.buildState(previous, 41, NO_LIMITS, 'sess-a', path.join(os.tmpdir(), 'ctxusage-mine')).decks
  );
  assert.strictEqual(
    kept.some(function (key) { return key.endsWith('ctxusage-yesterday'); }),
    false,
    'thirteen hours old is dropped'
  );
  assert.strictEqual(
    kept.some(function (key) { return key.endsWith('ctxusage-lunch'); }),
    true,
    'eleven hours old is a session parked over a meeting, and keeps its figure'
  );
});

test('a refresh with no reading of its own leaves the directory’s last one alone', function () {
  const dir = path.join(os.tmpdir(), 'ctxusage-quiet');
  const first = statusline.buildState({}, 41, NO_LIMITS, 'sess-a', dir);
  const next = statusline.buildState(first, null, NO_LIMITS, 'sess-a', dir);

  assert.strictEqual(Object.keys(first.decks).length, 1, 'the reading was there to keep');
  assert.deepStrictEqual(next.decks, first.decks, 'the same rule the top-level `ctx` follows');
});

test('a previous snapshot with no map, or a broken one, still writes this directory’s entry', function () {
  const dir = path.join(os.tmpdir(), 'ctxusage-first');
  const shapes = [{}, { decks: null }, { decks: 'nonsense' }, { decks: { bad: 7 } }];
  for (const before of shapes) {
    const decks = statusline.buildState(before, 41, NO_LIMITS, 'sess-a', dir).decks;
    const mine = Object.keys(decks).filter(function (key) { return decks[key].ctx === 41; });
    assert.strictEqual(
      mine.length,
      1,
      `a previous ${JSON.stringify(before)} is not evidence, and is not a throw either`
    );
  }
});

/**
 * A11's twelve hours are declared on both sides of a boundary there is nothing
 * to import across — `DECK_WINDOW_MS` in the status line, and again in
 * `deck/usage.mjs` — so nothing but this stops one moving without the other.
 * The two are asked about the same two ages rather than compared as numbers,
 * because it is the behaviour that has to agree: what the writer still keeps,
 * the reader still shows, and what the writer drops, the reader was already
 * refusing.
 */
test('the window the writer prunes on is the window the reader hides on', async function () {
  const home = makeHome();
  const inside = path.join(home, 'work', 'parked-over-lunch');
  const outside = path.join(home, 'work', 'finished-yesterday');
  // Both entries written by the writer, so they are keyed its way, then aged by
  // hand — which is the only part of a twelve-hour claim a test cannot wait for.
  const snapshot = statusline.buildState(
    statusline.buildState({}, 33, NO_LIMITS, 'sess-a', inside, { tokens: 33_000, window: 1_000_000 }),
    88, NO_LIMITS, 'sess-b', outside, { tokens: 88_000, window: 1_000_000 }
  );
  Object.keys(snapshot.decks).forEach(function (key) {
    const hours = snapshot.decks[key].dir.endsWith('parked-over-lunch') ? 11 : 13;
    snapshot.decks[key].at = new Date(Date.now() - hours * HOUR_MS).toISOString();
  });
  seedState(home, snapshot);

  assert.strictEqual(
    await ctxDetailIn(home, inside),
    '33k tok',
    'eleven hours old is still a reading to the deck'
  );
  assert.strictEqual(
    await ctxDetailIn(home, outside),
    null,
    'and thirteen hours old is not'
  );

  // One refresh from a third directory, so the prune runs without either of the
  // two being the entry being written.
  await runStatusline(home, JSON.stringify(Object.assign({}, SAMPLE_PAYLOAD, {
    session_id: 'sess-third',
    workspace: { current_dir: path.join(home, 'work', 'somewhere-else') },
  })));
  const kept = Object.values(JSON.parse(
    fs.readFileSync(path.join(home, '.claude', 'context-usage-state.json'), 'utf8')
  ).decks).map(function (entry) { return entry.dir; });

  assert.strictEqual(
    kept.some(function (key) { return key.endsWith('parked-over-lunch'); }),
    true,
    'the writer keeps what the reader will show'
  );
  assert.strictEqual(
    kept.some(function (key) { return key.endsWith('finished-yesterday'); }),
    false,
    'and drops what the reader was already refusing'
  );
});

/**
 * The join, run the way the two halves really run: the hook writes the file in
 * the process the harness launches, and the deck reads it as ESM.
 */
test('two sessions in two directories each leave their own figure, and the deck reads each its own', async function () {
  const home = makeHome();
  const one = path.join(home, 'work', 'alpha');
  const two = path.join(home, 'work', 'beta');
  const aRun = (id, dir, tokens) => JSON.stringify(Object.assign({}, SAMPLE_PAYLOAD, {
    session_id: id,
    workspace: { current_dir: dir },
    context_window: { total_input_tokens: tokens, context_window_size: 200_000, current_usage: { input_tokens: tokens } },
  }));

  assert.strictEqual((await runStatusline(home, aRun('sess-alpha', one, 60_000))).err, '');
  assert.strictEqual((await runStatusline(home, aRun('sess-beta', two, 20_000))).err, '');

  const written = JSON.parse(
    fs.readFileSync(path.join(home, '.claude', 'context-usage-state.json'), 'utf8')
  );
  assert.strictEqual(written.ctx, 10, 'the top level is still the last writer’s, untouched');
  assert.strictEqual(written.session_id, 'sess-beta');

  assert.strictEqual(await ctxDetailIn(home, one), '60k tok', 'alpha’s own figure');
  assert.strictEqual(await ctxDetailIn(home, two), '20k tok', 'beta’s own figure');
  assert.strictEqual(
    await ctxDetailIn(home, path.join(home, 'work', 'never-run')),
    null,
    'and a deck whose session never reported gets nothing, never a neighbour’s number'
  );
});

/** The same join on the printed line: one state file, two sessions, each run as its own process. */
test('two sessions', async function () {
  const home = makeHome();
  const dir = path.join(home, 'work', 'pilot');
  const now = Math.floor(Date.now() / 1000);
  const aRun = (id, tokens, rate_limits) => JSON.stringify({
    session_id: id,
    model: { display_name: 'Opus 5' },
    workspace: { project_dir: dir },
    context_window: { context_window_size: 1_000_000, current_usage: tokens === null ? null : { input_tokens: tokens } },
    rate_limits,
  });
  const limits = {
    five_hour: { used_percentage: 5, resets_at: now + 4 * 3600 + 13 * 60 + 30 },
    seven_day: { used_percentage: 13, resets_at: now + 2 * 86400 + 19 * 3600 + 30 * 60 },
  };
  const account = 'ses 5% 4h 13m - wk 13% 2d 19h';

  const alpha = await runStatusline(home, aRun('sess-alpha', 245_000, limits));
  assert.strictEqual(plain(alpha.out), 'ctx 94% 245k tok - ' + account);
  // Beta's payload carries no limits of its own: the account's are the file's.
  const beta = await runStatusline(home, aRun('sess-beta', 26_000));
  assert.strictEqual(plain(beta.out), 'ctx 10% 26k tok - ' + account);
  // A session with no reading yet, in the same folder, never shows a neighbour's.
  const fresh = await runStatusline(home, aRun('sess-fresh', null));
  assert.strictEqual(plain(fresh.out), 'ctx unknown - ' + account);
  assert.doesNotMatch(alpha.out + beta.out + fresh.out, /Opus|pilot|D\d|\n/, 'no model, folder, deck number or line break');
});

/**
 * The status-line payload's shape as Claude Code 2.1.337 sent it on 2026-12-06,
 * the same capture `capturedPayload` in context-size.test.js is modelled on:
 * its field names kept, its usage split over the three input fields and summed
 * to the count a test asks for, and a `used_percentage` that matches no window.
 */
function capturedShape(tokens, size) {
  return {
    session_id: 'sess-shape',
    model: { id: 'claude-sonnet-5-5', display_name: 'Sonnet 5.5' },
    workspace: { current_dir: 'C:/x/repo', project_dir: 'C:/x/repo', added_dirs: [] },
    version: '2.1.337',
    context_window: {
      total_input_tokens: tokens,
      total_output_tokens: 4,
      context_window_size: size === undefined ? 1000000 : size,
      current_usage: {
        input_tokens: 2,
        output_tokens: 4,
        cache_creation_input_tokens: tokens - 1002,
        cache_read_input_tokens: 1000,
      },
      used_percentage: 21,
      remaining_percentage: 79,
    },
  };
}

test('a payload with current_usage shows its count', function () {
  assert.deepStrictEqual(statusline.shownCount(capturedShape(84000)), { tokens: 84000, window: 1000000 });
});

test('no usage fields falls back to the transcript', function () {
  const home = makeHome();
  const transcript = path.join(home, 'session.jsonl');
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'user', message: { content: 'hello' } }),
    JSON.stringify({
      type: 'assistant',
      message: {
        model: 'claude-opus-5',
        usage: { input_tokens: 2, cache_creation_input_tokens: 19998, cache_read_input_tokens: 100000, output_tokens: 50 },
      },
    }),
  ].join('\n') + '\n', 'utf8');
  const data = { model: { display_name: 'Opus' }, workspace: { current_dir: 'C:/x/repo' } };

  const fromTranscript = Object.assign({ context_window: { used_percentage: 30 }, transcript_path: transcript }, data);
  const count = statusline.shownCount(fromTranscript);
  assert.strictEqual(count && count.tokens, 120000);

  const neither = Object.assign({ context_window: { used_percentage: 30 } }, data);
  assert.strictEqual(statusline.shownCount(neither), null);

  const gone = Object.assign({ context_window: { used_percentage: 30 }, transcript_path: path.join(home, 'nope.jsonl') }, data);
  assert.strictEqual(statusline.shownCount(gone), null, 'a transcript that is not there is no count');

  // JSON's 1e999 parses to Infinity, which would render as `ctx InfinityM`.
  const huge = path.join(home, 'huge.jsonl');
  fs.writeFileSync(huge, '{"type":"assistant","message":{"model":"claude-opus-5","usage":{"input_tokens":1e999}}}\n', 'utf8');
  const absurd = Object.assign({ context_window: {}, transcript_path: huge }, data);
  assert.strictEqual(statusline.shownCount(absurd), null, 'a count that is not finite is no count');
});

test('the transcript count is shown but never written to the deck entry', async function () {
  const home = makeHome();
  const dir = path.join(home, 'repo');
  const transcript = path.join(home, 'session.jsonl');
  fs.writeFileSync(transcript, JSON.stringify({
    type: 'assistant',
    message: { model: 'claude-opus-5', usage: { input_tokens: 2, cache_read_input_tokens: 119998 } },
  }) + '\n', 'utf8');

  const r = await runStatusline(home, JSON.stringify({
    session_id: 'sess-fallback',
    model: { display_name: 'Opus' },
    workspace: { current_dir: dir },
    context_window: { used_percentage: 30 },
    transcript_path: transcript,
  }));
  assert.strictEqual(r.err, '');
  assert.match(plain(r.out), /^ctx 46% 120k tok - /);

  const state = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'context-usage-state.json'), 'utf8'));
  const entries = Object.values(state.decks);
  assert.strictEqual(entries.length, 1);
  assert.strictEqual(entries[0].ctx, 30);
  assert.ok(!('tokens' in entries[0]), 'the fallback is display only (A5)');
});

test('only percentages are coloured', function () {
  const reset = Math.floor(Date.now() / 1000) + 3 * 3600;
  const readings = [
    { ctx: { tokens: 245000, window: 1000000 }, session: { pct: 5, resetsAt: reset }, weekly: { pct: 13, resetsAt: reset } },
    { ctx: { tokens: 300000, window: null }, session: { pct: 85, resetsAt: null }, weekly: { pct: 96, resetsAt: reset } },
    { ctx: null, session: { pct: 5, resetsAt: null }, weekly: null },
    { ctx: null, session: null, weekly: null },
  ];
  for (const reading of readings) {
    const segments = usageLine(reading, Date.now());
    const line = statusline.buildLine(segments);
    assert.strictEqual(plain(line), lineText(segments));
    assert.ok(line.endsWith('\u001b[0m'), 'colour must be reset');

    // Every run of text is an escape, its characters and a reset; the \x1b was missing once already.
    const runs = Array.from(line.matchAll(/\u001b\[([0-9;]+)m([^\u001b]+)\u001b\[0m/g));
    assert.strictEqual(runs.map(function (r) { return r[0]; }).join(''), line, 'nothing is drawn outside a run');
    for (const [, code, text] of runs) {
      if (/^\d+%$/.test(text)) assert.match(code, /^1;/, text + ' is bold');
      else assert.strictEqual(code, '90', JSON.stringify(text) + ' is grey');
    }
  }
});

test('each band has its colour', function () {
  const codeOf = function (reading) {
    const line = statusline.buildLine(usageLine(Object.assign({ session: null, weekly: null }, reading), Date.now()));
    return /\u001b\[([0-9;]+)m\d+%/.exec(line)[1];
  };
  const ctx = function (tokens) { return codeOf({ ctx: { tokens: tokens, window: null } }); };
  const ses = function (pct) { return codeOf({ session: { pct: pct, resetsAt: null } }); };
  assert.deepStrictEqual([ctx(1000), ctx(245000), ctx(300000)], ['1;32', '1;33', '1;31'], 'green, yellow, bold red');
  assert.deepStrictEqual([ses(5), ses(80), ses(90), ses(95)], ['1;32', '1;33', '1;31', '1;41'], 'red-backed from 95');
});

test('every concurrent instance is warned, not just the first to notice', async function () {
  // A plan limit is account-wide, but the warning has to reach each agent that
  // is spending it. Before the claim was keyed per session, whichever instance
  // ran a tool first took the only claim and the rest carried on unaware.
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 96, resetsAt: 4102444800 }, weekly: null });

  const first = await runAlert(home, 'session-a');
  const second = await runAlert(home, 'session-b');
  const third = await runAlert(home, 'session-c');

  for (const r of [first, second, third]) {
    assert.notStrictEqual(r.out, '', 'each session should get its own warning');
    assert.match(JSON.parse(r.out).systemMessage, /96%/);
  }

  // ...and still exactly once each, which is the property the claim exists for.
  assert.strictEqual((await runAlert(home, 'session-a')).out, '');
  assert.strictEqual((await runAlert(home, 'session-b')).out, '');
});

test('a payload with no session id still warns, on the shared key', async function () {
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 96, resetsAt: 4102444800 }, weekly: null });

  const first = await runAlert(home, null);
  assert.notStrictEqual(first.out, '', 'a missing id must not mean silence');
  // Falling back to one shared key, so it does not repeat on every tool call.
  assert.strictEqual((await runAlert(home, null)).out, '');
});

test('a session id that is only punctuation cannot escape the claim directory', function () {
  assert.strictEqual(alert.sessionKey('../../etc/passwd'), 'etcpasswd');
  assert.strictEqual(alert.sessionKey('///'), 'x');
  assert.strictEqual(alert.sessionKey(undefined), 'x');
});

test('an agent id that is only punctuation cannot escape the claim directory either', function () {
  // agentId goes through the same sanitizer as sessionId, joined with `~`;
  // nothing from either input can put a `/`, a `.`, or the join character
  // itself into the file name that ends up under CLAIM_DIR.
  assert.strictEqual(alert.sessionKey('sess-a', '../../etc/passwd'), 'sess-a~etcpasswd');
  assert.strictEqual(alert.sessionKey('sess-a', '///'), 'sess-a');
  assert.strictEqual(alert.sessionKey('sess-a', undefined), 'sess-a');
});

// ---------------------------------------------------------------------------
// How the alert reaches a friend's machine
//
// The statusline is settings-only and has to be merged into ~/.claude/settings.json
// by scripts/install-settings.mjs. The alert is not: a plugin can register its own
// PostToolUse hook, so it does, and nothing absolute is written into a user's
// settings for it.
// ---------------------------------------------------------------------------

const REPO_ROOT = path.join(__dirname, '..', '..');

function hooksJson() {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'hooks', 'hooks.json'), 'utf8'));
}

function everyHookCommand(config) {
  const commands = [];
  for (const entries of Object.values(config.hooks || {})) {
    for (const entry of entries) {
      for (const hook of entry.hooks || []) commands.push(hook.command);
    }
  }
  return commands;
}

test('the plugin registers the alert itself, on PostToolUse', function () {
  const config = hooksJson();
  const post = config.hooks.PostToolUse;
  assert.ok(Array.isArray(post) && post.length >= 1, 'PostToolUse must be registered');

  // Slice 5 put a single process in front of the registration: this hook runs
  // after every tool call, so the lanes share one spawn rather than one each.
  // The alert is still registered — as a module of `hooks/post-tool.js`, which
  // names it and calls it, and which that slice's tests hold to.
  const alerts = post
    .flatMap(function (entry) { return entry.hooks || []; })
    .filter(function (hook) { return /post-tool\.js/.test(hook.command); });

  assert.strictEqual(alerts.length, 1, 'exactly one alert registration');
  assert.strictEqual(alerts[0].type, 'command');
  assert.strictEqual(typeof alerts[0].timeout, 'number', 'a hook on every tool call needs a timeout');
  assert.ok(alerts[0].timeout <= 10, 'and a short one');
  assert.ok(
    require('../post-tool.js').MODULES.some(function (module) {
      return /context-usage-alert/.test(module.file);
    }),
    'and the process that is registered still runs this alert'
  );
});

test('the plugin also registers the alert on SessionStart, so a fresh session is warned before its first tool call', function () {
  const config = hooksJson();
  const starts = (config.hooks.SessionStart || [])
    .flatMap(function (entry) { return entry.hooks || []; })
    .filter(function (hook) { return /context-usage-alert\.js/.test(hook.command); });

  assert.strictEqual(starts.length, 1, 'exactly one SessionStart registration reaching the alert');
  assert.strictEqual(starts[0].type, 'command');
  assert.strictEqual(typeof starts[0].timeout, 'number', 'a hook on every session start needs a timeout');
  assert.ok(starts[0].timeout <= 10, 'and a short one');
});

test('the alert is addressed through the plugin root, never an absolute path', function () {
  for (const command of everyHookCommand(hooksJson())) {
    assert.match(command, /\$\{CLAUDE_PLUGIN_ROOT\}/, 'every hook command resolves from the plugin root');
    assert.ok(!/[A-Za-z]:[\/]/.test(command), 'no drive-letter path in ' + command);
    assert.ok(!/(^|[\s"'])\/(home|Users)\//.test(command), 'no posix home path in ' + command);
  }
});

test('every script a hook names is actually shipped', function () {
  for (const command of everyHookCommand(hooksJson())) {
    const match = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"']+)/.exec(command);
    assert.ok(match, 'a hook command must name a file under the plugin root: ' + command);
    assert.ok(
      fs.existsSync(path.join(REPO_ROOT, match[1])),
      match[1] + ' is registered as a hook but not shipped'
    );
  }
});

test('an expired limit raises no alert', async function () {
  const home = makeHome();
  seedState(home, { ctx: 20, session: { pct: 95, resetsAt: Math.floor(Date.now() / 1000) - 1 }, weekly: null });

  const r = await runAlert(home);
  assert.strictEqual(r.out, '', 'nothing announced for a window that has ended');
  const claims = path.join(home, '.claude', 'context-usage-claims');
  assert.deepStrictEqual(fs.existsSync(claims) ? fs.readdirSync(claims) : [], [], 'and no claim taken');
});
