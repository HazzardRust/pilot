/**
 * A scratch deck has its own usage (status-line-truth S3, L4): the daemon `startScratch` spawns, and
 * every session it starts, resolve the usage file inside the scratch dir, so neither reads nor
 * writes the live one. "The live file" here is a temp file the test process points
 * `PILOT_USAGE_FILE` at, which a scratch deck inherits unless it is given its own; the real
 * `~/.claude/context-usage-state.json` is never touched. Each file is written by the status-line
 * hook itself, never by hand, and each deck is stopped by its own pid.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import './no-open.mjs';
import { bearer } from '../../hooks/lib/deck-secret.js';
import usageLines from '../../hooks/lib/usage-line.js';
import { daemonEnv, startScratch, stopScratch } from '../scratch.mjs';

const HOOK = fileURLToPath(new URL('../../hooks/context-usage-statusline.js', import.meta.url));
const { lineText } = usageLines;
const NOW_S = Math.floor(Date.now() / 1000);

const temp = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
};

/** One status-line render in `repo` with these figures, under `env`; the hook writes wherever `env` resolves. */
function render(env, repo, { ctx, ses, wk }) {
  const payload = {
    session_id: 'scratch-usage-test',
    workspace: { project_dir: repo },
    context_window: { used_percentage: ctx, current_usage: { input_tokens: ctx * 1000 } },
    rate_limits: {
      five_hour: { used_percentage: ses, resets_at: NOW_S + 3600 },
      seven_day: { used_percentage: wk, resets_at: NOW_S + 86_400 },
    },
  };
  const run = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(payload), env, encoding: 'utf8', timeout: 10_000 });
  assert.equal(run.status, 0, run.stderr);
}

/** `PILOT_USAGE_FILE` at a live-standing temp file the hook has written, for this test only. */
function liveFile(t, repo) {
  const file = path.join(temp(t, 'pilot-live-usage-'), 'context-usage-state.json');
  const previous = process.env.PILOT_USAGE_FILE;
  process.env.PILOT_USAGE_FILE = file;
  t.after(() => {
    if (previous === undefined) delete process.env.PILOT_USAGE_FILE;
    else process.env.PILOT_USAGE_FILE = previous;
  });
  render(process.env, repo, { ctx: 73, ses: 88, wk: 91 });
  return file;
}

async function scratch(t) {
  const deck = await startScratch();
  t.after(() => stopScratch(deck.pid));
  return deck;
}

const usage = async ({ url, dir }, repo) =>
  (await fetch(`${url}/api/usage?run=${encodeURIComponent(repo)}`, { headers: bearer(dir), signal: AbortSignal.timeout(5000) })).json();

test('a scratch deck reads its own file', async (t) => {
  const repo = temp(t, 'pilot-usage-repo-');
  liveFile(t, repo);
  const deck = await scratch(t);

  assert.equal(lineText((await usage(deck, repo)).line), 'ctx unknown - ses unknown - wk unknown', 'no scratch file: all three unknown, never the live figures');

  render({ ...process.env, PILOT_USAGE_FILE: path.join(deck.dir, 'context-usage-state.json') }, repo, { ctx: 12, ses: 34, wk: 56 });
  const seeded = await usage(deck, repo);
  assert.deepEqual([seeded.line[0].detail, seeded.line[1].pct, seeded.line[2].pct], ['12k tok', '34%', '56%'], 'the scratch file figures');
});

test('a scratch session writes the scratch file', async (t) => {
  const repo = temp(t, 'pilot-usage-repo-');
  const deck = await scratch(t);
  // A home whose usage file is the sentinel: where the hook would write with no PILOT_USAGE_FILE.
  const home = temp(t, 'pilot-usage-home-');
  const sentinel = path.join(home, '.claude', 'context-usage-state.json');
  fs.mkdirSync(path.dirname(sentinel), { recursive: true });
  fs.writeFileSync(sentinel, '{}');
  // Whole seconds, which the file system stores exactly: a millisecond time can read back a fraction short.
  const past = new Date((Math.floor(Date.now() / 1000) - 60) * 1000);
  fs.utimesSync(sentinel, past, past);
  const { PILOT_USAGE_FILE, ...outside } = process.env;

  render(daemonEnv(deck.dir, new URL(deck.url).port, { ...outside, HOME: home, USERPROFILE: home }), repo, { ctx: 21, ses: 43, wk: 65 });

  assert.equal(fs.statSync(sentinel).mtimeMs, past.getTime(), 'the home file is untouched');
  const written = JSON.parse(fs.readFileSync(path.join(deck.dir, 'context-usage-state.json'), 'utf8'));
  assert.deepEqual([written.session?.pct, written.weekly?.pct], [43, 65], 'the render landed in the scratch dir');
});
