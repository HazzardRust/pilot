/** compaction-trial S1: compact or clear (`deck/compact-policy.mjs`), from the session's own transcript. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import './no-open.mjs';
import { resetFor } from '../compact-policy.mjs';
import { boundary, call, writeSession } from './lib/session-rows.mjs';

const HANDOFF = { id: 'itm_0123456789ab', kind: 'handoff' };

/** A repository and a home of this test's own, so no git setting of the machine's is read. */
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-policy-'));
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = dir;
  process.env.USERPROFILE = dir;
  t.after(() => {
    for (const [name, value] of Object.entries(before)) value === undefined ? delete process.env[name] : process.env[name] = value;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  execFileSync('git', ['init', '-q', dir]);
  return { dir, ask: (rows, handoff = HANDOFF) => resetFor({ transcript: writeSession(dir, rows), handoff, repo: dir }) };
}

test('two compactions, then a clear, whoever asked for them', (t) => {
  const { ask } = scratch(t);
  const full = () => [call(60_000), call(230_000)];

  assert.deepEqual(ask(full()), { act: 'compact', nth: 1, left: null });
  assert.deepEqual(ask([...full(), boundary('auto'), ...full()]), { act: 'compact', nth: 2, left: 60_000 });
  assert.equal(ask([...full(), boundary('auto'), ...full(), boundary('manual'), ...full()]).act, 'clear');
});

test('the left size is the first call after the last compaction, and 100,000 is the most it may be', (t) => {
  const { dir, ask } = scratch(t);
  const after = (left) => [call(230_000), boundary(), call(left), call(230_000)];

  assert.equal(ask(after(100_000)).act, 'compact');
  assert.deepEqual(ask(after(100_001)), { act: 'clear', why: 'left 100001' });
  assert.equal(ask([call(230_000), boundary()]).act, 'clear', 'no call after it, so no size');
  assert.deepEqual(resetFor({ transcript: path.join(dir, 'gone.jsonl'), handoff: HANDOFF, repo: dir }), { act: 'clear', why: 'transcript unreadable' });
  assert.equal(ask([]).act, 'clear', 'an empty transcript');
});

test('a session under the advisory mark clears', (t) => {
  const { ask } = scratch(t);
  assert.equal(ask([call(224_999)]).act, 'clear');
  assert.equal(ask([call(225_000)]).act, 'compact');
});

test('the switch: off and an unknown word clear, on compacts', (t) => {
  const { dir, ask } = scratch(t);
  const set = (value) => execFileSync('git', ['-C', dir, 'config', 'pilot.compaction', value]);

  for (const [value, act] of [['off', 'clear'], ['maybe', 'clear'], ['on', 'compact']]) {
    set(value);
    const answer = ask([call(230_000)]);
    assert.equal(answer.act, act, value);
    if (act === 'clear') assert.match(answer.why, /pilot\.compaction/, 'the log line names the setting');
  }
});
