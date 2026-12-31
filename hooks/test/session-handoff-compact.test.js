#!/usr/bin/env node
/**
 * compaction-trial S1: the hand-off a compaction hands over (`hooks/session-handoff.js`), and the clear after a failed
 * one. The marks are the look's own (`deck/run-claim.mjs`), so the two sides are tested as they meet.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const lane = require('../session-handoff.js');

const SESSION = '3cab93a1-875a-4fce-8a23-a5ac6d2368cc';
const NEXT = 'read docs/f05.txt next';

/** A home and a folder of this test's own, and a deck holding one open hand-off and its record. */
async function handedOff(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-lane-compact-'));
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PILOT_DECK_PORT: process.env.PILOT_DECK_PORT };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  const cwd = path.join(home, 'repo');
  fs.mkdirSync(cwd);
  const item = {
    id: 'itm_' + crypto.randomBytes(6).toString('hex'), kind: 'handoff', title: 'Handoff: the run', body: NEXT,
    repo: cwd, postedAt: new Date().toISOString(), replies: [],
  };
  const items = [item];
  const server = http.createServer(function (request, response) {
    request.resume();
    response.writeHead(200, { 'content-type': 'application/json' });
    if (request.url.startsWith('/api/runs')) return response.end(JSON.stringify({ runs: [] }));
    if (request.method === 'GET') return response.end(JSON.stringify({ record: { slug: 'x', feature: 'the run', next: NEXT }, yellow: null }));
    return response.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ seq: 1, total: 1, items: items }) }] }));
  });
  await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve); });
  process.env.PILOT_DECK_PORT = String(server.address().port);
  t.after(async function () {
    server.closeAllConnections();
    await new Promise(function (resolve) { server.close(resolve); });
    for (const name of Object.keys(before)) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  const claims = await import('../../deck/run-claim.mjs');
  const starts = async function (source, session) {
    const answer = await lane.run({ session_id: session || SESSION, transcript_path: path.join(home, 't.jsonl'), cwd: cwd, hook_event_name: 'SessionStart', source: source });
    return answer && answer.payload.hookSpecificOutput.additionalContext;
  };
  return { home: home, item: item, items: items, claims: claims, starts: starts };
}

test('a compaction that failed after its start still hands the record to the clear', async function (t) {
  const run = await handedOff(t);
  assert.ok(run.claims.markCompact(run.item.id, { session: SESSION, nth: 1 }));
  assert.ok((await run.starts('compact')).includes(NEXT), 'the compaction is handed the record');
  assert.ok(run.claims.compactHanded(run.item.id));

  run.claims.unmarkCompact(run.item.id); // what the look's `uncompacted` does before it answers `clear`
  const cleared = await run.starts('clear', crypto.randomUUID());

  assert.ok(cleared && cleared.includes(NEXT), 'and so is the cleared session');
  assert.strictEqual(await run.starts('clear', crypto.randomUUID()), null, 'once');
});

test("another session's compaction is not taken for the hand-off's", async function (t) {
  const run = await handedOff(t);
  run.claims.markCompact(run.item.id, { session: SESSION, nth: 1 });

  await run.starts('compact', crypto.randomUUID());

  assert.strictEqual(run.claims.compactHanded(run.item.id), false);
});

test('while a session is compacted, no other start is handed its hand-off', async function (t) {
  const run = await handedOff(t);
  run.claims.markCompact(run.item.id, { session: SESSION, nth: 1 });

  for (const source of ['startup', 'clear', 'compact']) assert.strictEqual(await run.starts(source, crypto.randomUUID()), null, source);
  assert.ok((await run.starts('compact')).includes(NEXT), 'the compacted session is');
});

/** Put `CLAUDE_PID` back after the test. */
function keepPid(t) {
  const before = process.env.CLAUDE_PID;
  t.after(function () { if (before === undefined) delete process.env.CLAUDE_PID; else process.env.CLAUDE_PID = before; });
}

test('a /clear typed as the compaction ends is handed the run too, once and in the words of a clear', async function (t) {
  const run = await handedOff(t);
  keepPid(t);
  const { look } = await import('../../deck/run-look.mjs');
  run.claims.markCompact(run.item.id, { session: SESSION, nth: 1, pid: 4242 });
  await run.starts('compact');
  const taken = await look('cleared', { repo: path.join(run.home, 'repo'), id: run.item.id }, { ppid: 4242 });
  assert.strictEqual(taken.act, 'submit');

  process.env.CLAUDE_PID = '4343';
  assert.strictEqual(await run.starts('clear', crypto.randomUUID()), null, 'another process');
  process.env.CLAUDE_PID = '4242';
  const cleared = await run.starts('clear', crypto.randomUUID());
  assert.ok(cleared && cleared.includes(NEXT), 'the cleared session');
  assert.doesNotMatch(cleared, /wins over the summary/);
  assert.strictEqual(await run.starts('clear', crypto.randomUUID()), null, 'once');
});

test("a /clear typed while the session is compacted is handed the run, in that session's process alone", async function (t) {
  const run = await handedOff(t);
  keepPid(t);
  run.claims.markCompact(run.item.id, { session: SESSION, nth: 1, pid: 4242 });

  process.env.CLAUDE_PID = '4343';
  assert.strictEqual(await run.starts('clear', crypto.randomUUID()), null, 'another process');
  process.env.CLAUDE_PID = '4242';
  assert.strictEqual(await run.starts('compact', crypto.randomUUID()), null, 'a compaction of another session');
  assert.ok((await run.starts('clear', crypto.randomUUID())).includes(NEXT), 'the cleared session');
  assert.strictEqual(await run.starts('compact'), null, 'the compaction it overtook is handed nothing');
  run.claims.unmarkCompact(run.item.id); // what the look's `open` does for a hand-off already taken
  assert.strictEqual(await run.starts('startup', crypto.randomUUID()), null, 'nor is any start once the mark is gone');
});

test('a stale mark hands nothing over to a later compaction of its own session, and a clear still gets the run', async function (t) {
  const run = await handedOff(t);
  run.claims.markCompact(run.item.id, { session: SESSION, nth: 1 });
  const old = new Date(Date.now() - 6 * 60_000);
  fs.utimesSync(path.join(run.claims.claimDir(), 'compact-' + run.item.id + '.stamp'), old, old);

  assert.strictEqual(await run.starts('compact'), null);
  assert.ok((await run.starts('clear', crypto.randomUUID())).includes(NEXT));
});

test('a mark whose session died goes stale: the next start is handed the run, and that session no more', async function (t) {
  const run = await handedOff(t);
  run.claims.markCompact(run.item.id, { session: SESSION, nth: 1 });
  const old = new Date(Date.now() - 6 * 60_000);
  fs.utimesSync(path.join(run.claims.claimDir(), 'compact-' + run.item.id + '.stamp'), old, old);

  assert.ok((await run.starts('startup', crypto.randomUUID())).includes(NEXT));
  assert.strictEqual(await run.starts('compact'), null);
});

test('a compaction is handed its own hand-off, not a newer one another session posted', async function (t) {
  const run = await handedOff(t);
  run.claims.markCompact(run.item.id, { session: SESSION, nth: 1 });
  const newer = Object.assign({}, run.item, { id: 'itm_' + crypto.randomBytes(6).toString('hex'), body: 'another run' });
  run.items.push(newer);

  const handed = await run.starts('compact');

  assert.ok(handed.includes('--- begin ' + run.item.id));
  assert.ok((await run.starts('clear', crypto.randomUUID())).includes('--- begin ' + newer.id), 'the newer one is left for its own');
});

test('the notice after a compaction says so, and never /clear', async function (t) {
  const run = await handedOff(t);
  const record = { slug: 'x', next: NEXT };

  const compacted = lane.notice(run.item, record, 'compact');
  assert.match(compacted, /compacted/);
  assert.match(compacted, /wins over the summary/);
  assert.doesNotMatch(compacted, /\/clear/);
  assert.match(lane.notice(run.item, record), /\/clear/, 'a clear reads as it did');
});

test('a due comparison is said with the hand-off', async function (t) {
  const run = await handedOff(t);
  const { deckDir } = require('../lib/deck-secret.js');
  const row = function (n) { return JSON.stringify({ at: new Date().toISOString(), step: 'compacted', kind: 'handoff', item: 'itm_' + n, session: SESSION }) + '\n'; };
  fs.mkdirSync(deckDir(), { recursive: true });
  fs.writeFileSync(path.join(deckDir(), 'handoff-trace.jsonl'), Array.from({ length: 10 }, function (_, n) { return row(n); }).join(''));

  assert.match(await run.starts('clear'), /pilot compactions/);
});
