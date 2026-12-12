/** The call log (ADR 0275, issue #246): one row per model call, numbers and labels only, read incrementally. */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { tempDeck } from '../testUtils.mjs';
import { storeDir } from '../store.mjs';
import { callLogDir, collectCalls, shellKind, startCallLog } from '../call-log.mjs';

const SECRET = 'sk-live-DO-NOT-LOG-THIS';
const HOUR = 60 * 60 * 1000;

function assistant({ id, req, ts, content, usage, extra = {} }) {
  return JSON.stringify({
    type: 'assistant', timestamp: ts, sessionId: 'sess-1', cwd: 'C:\\work\\repo', gitBranch: 'main',
    version: '9.9.9', entrypoint: 'cli', requestId: req, effort: 'high', ...extra,
    message: {
      id, model: 'claude-opus-5-5', role: 'assistant', stop_reason: 'tool_use', content,
      usage: {
        input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 50,
        output_tokens_details: { thinking_tokens: 20 }, service_tier: 'standard', speed: 'standard',
        cache_creation: { ephemeral_5m_input_tokens: 60, ephemeral_1h_input_tokens: 40 }, ...usage,
      },
    },
  });
}

function scratch(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'call-log-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projects = path.join(root, 'projects');
  fs.mkdirSync(path.join(projects, 'proj'), { recursive: true });
  return { projects, out: path.join(root, 'out'), file: path.join(projects, 'proj', 'sess-1.jsonl') };
}

// A minute on: a file's mtime can read a hair past `Date.now()`, which would hold its last call back.
const collect = (s, opts = {}) => collectCalls({ projectsRoot: s.projects, root: s.out, settleMs: 0, now: Date.now() + 60_000, ...opts });

const rows = ({ out }) =>
  fs.readdirSync(callLogDir(out)).filter((f) => f.startsWith('calls-')).sort().flatMap((f) =>
    fs.readFileSync(path.join(callLogDir(out), f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));

test('a call written as several lines is one row, with every tool it made, and nothing a session said', async (t) => {
  const s = scratch(t);
  fs.writeFileSync(s.file, [
    JSON.stringify({ type: 'user', timestamp: '2026-12-09T01:00:00.000Z', message: { role: 'user', content: `my key is ${SECRET}` } }),
    assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:01.000Z', content: [{ type: 'text', text: `noted ${SECRET}` }] }),
    assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:01.000Z', content: [{ type: 'tool_use', name: 'Bash', input: { command: `pilot wait-for --file x # ${SECRET}` } }] }),
    assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:01.000Z', content: [{ type: 'tool_use', name: 'Read', input: { file_path: SECRET } }] }),
    assistant({ id: 'm2', req: 'r2', ts: '2026-12-09T01:00:31.000Z', content: [{ type: 'tool_use', name: 'Agent', input: { subagent_type: 'pilot:pilot-qa', prompt: SECRET } }] }),
  ].join('\n') + '\n');

  const summary = await collect(s);
  assert.equal(summary.rows, 2);
  const [a, b] = rows(s);
  assert.deepEqual(a.tools, ['Bash', 'Read']);
  assert.deepEqual(a.shell, ['wait']);
  assert.deepEqual(
    [a.input, a.cacheWrite, a.cacheWrite5m, a.cacheWrite1h, a.cacheRead, a.output, a.thinking, a.context],
    [2, 100, 60, 40, 1000, 50, 20, 1102],
  );
  assert.equal(a.model, 'claude-opus-5-5');
  assert.equal(a.session, 'sess-1');
  assert.equal(a.transcript, 'proj/sess-1.jsonl');
  assert.equal(a.gapMs, null);
  assert.equal(b.gapMs, 30000);
  assert.deepEqual(b.spawned, ['pilot:pilot-qa']);
  for (const f of fs.readdirSync(callLogDir(s.out))) {
    assert.ok(!fs.readFileSync(path.join(callLogDir(s.out), f), 'utf8').includes(SECRET), `${f} holds session content`);
  }
});

test('a second collection adds only what was written since the first', async (t) => {
  const s = scratch(t);
  fs.writeFileSync(s.file, assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:00.000Z', content: [] }) + '\n');
  await collect(s);
  await collect(s);
  assert.equal(rows(s).length, 1);
  fs.appendFileSync(s.file, assistant({ id: 'm2', req: 'r2', ts: '2026-12-09T01:05:00.000Z', content: [] }) + '\n');
  await collect(s);
  const got = rows(s);
  assert.deepEqual(got.map((r) => r.msg), ['m1', 'm2']);
  assert.equal(got[1].gapMs, 300000);
  assert.equal(fs.readFileSync(path.join(callLogDir(s.out), 'runs.jsonl'), 'utf8').trim().split('\n').length, 3);
});

test('the last call of a file still being written is held until its lines are all there', async (t) => {
  const s = scratch(t);
  fs.writeFileSync(s.file, [
    assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:00.000Z', content: [] }),
    assistant({ id: 'm2', req: 'r2', ts: '2026-12-09T01:00:10.000Z', content: [{ type: 'text', text: 'hi' }] }),
  ].join('\n') + '\n');
  await collect(s, { settleMs: HOUR }); // written just now: m2 may have more lines coming
  assert.deepEqual(rows(s).map((r) => r.msg), ['m1']);
  fs.appendFileSync(s.file, assistant({ id: 'm2', req: 'r2', ts: '2026-12-09T01:00:10.000Z', content: [{ type: 'tool_use', name: 'Grep', input: {} }] }) + '\n');
  await collect(s);
  const got = rows(s);
  assert.deepEqual(got.map((r) => r.msg), ['m1', 'm2']);
  assert.deepEqual(got[1].tools, ['Grep']);
});

test('a half-written last line is left for the next collection', async (t) => {
  const s = scratch(t);
  const full = assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:00.000Z', content: [] });
  fs.writeFileSync(s.file, full.slice(0, 80));
  await collect(s);
  assert.equal(rows(s).length, 0);
  fs.writeFileSync(s.file, full + '\n');
  await collect(s);
  assert.equal(rows(s).length, 1);
});

test('a line longer than one read chunk is read whole', async (t) => {
  const s = scratch(t);
  const big = 'x'.repeat(3 * (1 << 20));
  fs.writeFileSync(s.file, [
    assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:00.000Z', content: [{ type: 'text', text: big }] }),
    assistant({ id: 'm2', req: 'r2', ts: '2026-12-09T01:00:05.000Z', content: [] }),
  ].join('\n') + '\n');
  await collect(s);
  assert.deepEqual(rows(s).map((r) => r.msg), ['m1', 'm2']);
});

test('a subagent row carries its agent type from the meta file, never its description', async (t) => {
  const s = scratch(t);
  const dir = path.join(s.projects, 'proj', 'sess-1', 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'pilot:pilot-implementer', spawnDepth: 2, model: 'sonnet', description: SECRET }));
  fs.writeFileSync(path.join(dir, 'agent-a1.jsonl'), assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:00.000Z', content: [], extra: { isSidechain: true, agentId: 'a1' } }) + '\n');
  await collect(s);
  const [row] = rows(s);
  assert.equal(row.subagent, true);
  assert.equal(row.agentType, 'pilot:pilot-implementer');
  assert.equal(row.spawnDepth, 2);
  assert.equal(row.agentId, 'a1');
  assert.ok(!JSON.stringify(row).includes(SECRET));
});

test('calls are filed by their own month', async (t) => {
  const s = scratch(t);
  fs.writeFileSync(s.file, [
    assistant({ id: 'm1', req: 'r1', ts: '2026-11-30T23:59:00.000Z', content: [] }),
    assistant({ id: 'm2', req: 'r2', ts: '2026-12-01T00:01:00.000Z', content: [] }),
  ].join('\n') + '\n');
  await collect(s);
  assert.deepEqual(fs.readdirSync(callLogDir(s.out)).filter((f) => f.startsWith('calls-')).sort(), ['calls-2026-11.jsonl', 'calls-2026-12.jsonl']);
});

test('a call made before the switch was last turned on is never written', async (t) => {
  const s = scratch(t);
  fs.writeFileSync(s.file, [
    assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:00.000Z', content: [] }),
    assistant({ id: 'm2', req: 'r2', ts: '2026-12-09T03:00:00.000Z', content: [] }),
  ].join('\n') + '\n');
  await collect(s, { notBefore: Date.parse('2026-12-09T02:00:00.000Z') });
  assert.deepEqual(rows(s).map((r) => r.msg), ['m2']);
});

test('a shell call is kept as its category only', () => {
  assert.equal(shellKind('pilot checks --wait'), 'wait');
  assert.equal(shellKind('Start-Sleep 5'), 'wait');
  assert.equal(shellKind('node --test deck/test'), 'test');
  assert.equal(shellKind('cd x && git status'), 'git');
  assert.equal(shellKind('gh issue list'), 'gh');
  assert.equal(shellKind('ls'), 'other');
  assert.equal(shellKind(undefined), 'other');
});

function stubbed(t, at, projects) {
  let clock = at;
  const scheduled = [];
  const log = startCallLog({ now: () => clock, schedule: (fn) => scheduled.push(fn) && { unref() {} }, projectsRoot: projects });
  t.after(() => log.stop());
  return {
    fire(atMs) {
      clock = atMs;
      return scheduled[scheduled.length - 1]();
    },
  };
}

test('the daemon tick collects into the deck store, and collects nothing with logging off', async (t) => {
  tempDeck(t);
  const s = scratch(t);
  fs.writeFileSync(s.file, assistant({ id: 'm1', req: 'r1', ts: '2026-12-09T01:00:00.000Z', content: [] }) + '\n');
  const at = Date.parse('2026-12-09T09:59:00.000Z');
  // The stubbed clock is fixed, so the transcript's mtime must be too, or it reads as freshly written and is held back.
  fs.utimesSync(s.file, new Date('2026-12-09T01:00:00.000Z'), new Date('2026-12-09T01:00:00.000Z'));

  fs.writeFileSync(path.join(storeDir(), 'usage-log.json'), JSON.stringify({ enabled: false, at: '2026-12-09T00:00:00.000Z' }));
  const off = stubbed(t, at, s.projects);
  assert.equal(await off.fire(at + 60_000), undefined);
  assert.equal(fs.existsSync(callLogDir()), false, 'off writes nothing');

  fs.writeFileSync(path.join(storeDir(), 'usage-log.json'), JSON.stringify({ enabled: true, at: '2026-12-09T00:00:00.000Z' }));
  const on = stubbed(t, at, s.projects);
  const summary = await on.fire(at + 60_000);
  assert.equal(summary.rows, 1);
  assert.equal(rows({ out: storeDir() })[0].msg, 'm1');
});
