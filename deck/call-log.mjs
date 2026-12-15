/**
 * The call log (ADR 0275, issue #246): one JSON row per model call, numbers and labels only, copied
 * out of Claude Code's session transcripts so a change to the crew can be weighed afterwards
 * against what it cost. The usage log (ADR 0043) sums a half hour; this keeps each call.
 *
 * The daemon runs it at every half-hour boundary, beside the usage log and under the same switch
 * (ADR 0095). It is incremental: `calls/state.json` holds how far into each transcript it has read, so
 * a tick costs what was written since the last one, and a deck that was down catches up on the
 * next tick it runs. Nothing a session said is ever written: no prompt, no reply, no command
 * text, no tool input. A shell call is kept as a category, an Agent call as its subagent type.
 *
 * In `<storeDir>/calls/`:
 *   calls-YYYY-MM.jsonl  one row per call, filed by the call's month; never pruned
 *   runs.jsonl           one line per collection
 *   state.json           byte offsets per transcript; deleting it re-reads everything
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { privateDir } from '../hooks/lib/atomic-write.js';
import { storeDir } from './store-dir.mjs';
import { readUsageSwitch } from './usage-switch.mjs';

export const callLogDir = (root = storeDir()) => path.join(root, 'calls');

const defaultProjects = () => path.join(os.homedir(), '.claude', 'projects');

/**
 * A call is written as several transcript lines, one per content block. The last call of a file
 * is held back until the file has been quiet this long, so a call still being written is not
 * logged with half its tools.
 */
export const SETTLE_MS = 3 * 60 * 1000;

const WINDOW_MS = 30 * 60 * 1000;
const NL = 0x0a;
const CHUNK = 1 << 20;
const USAGE = Buffer.from('"usage"');

async function transcripts(dir, into = []) {
  let entries;
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return into;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await transcripts(p, into);
    else if (e.name.endsWith('.jsonl')) into.push(p);
  }
  return into;
}

/** A shell command reduced to a category. The command itself is never kept. */
export function shellKind(command) {
  const c = String(command || '');
  if (/pilot wait|wait-for|(^|[\s;&|])sleep\s|Start-Sleep|ls-remote|gh run (watch|view|list)|gh pr checks|checks --wait/.test(c)) return 'wait';
  if (/vitest|jest|playwright|npm (run )?(test|lint|build)|node --test|tsc\b|eslint|next build|pilot (test|integrate|sync)/.test(c)) return 'test';
  if (/(^|[\s;&|{(])git\s/.test(c)) return 'git';
  if (/(^|[\s;&|{(])gh\s/.test(c)) return 'gh';
  return 'other';
}

function addLabels(content, row) {
  if (!Array.isArray(content)) return;
  for (const block of content) {
    if (!block || block.type !== 'tool_use') continue;
    const name = String(block.name || '?');
    row.tools.push(name);
    if (name === 'Bash' || name === 'PowerShell') row.shell.push(shellKind(block.input?.command));
    if (name === 'Agent' && typeof block.input?.subagent_type === 'string') row.spawned.push(block.input.subagent_type);
  }
}

/** A subagent transcript's type and depth, from the `.meta.json` beside it; never its description. */
async function subagentMeta(file) {
  if (!/[\\/]subagents[\\/]/.test(file)) return null;
  try {
    const m = JSON.parse(await fs.promises.readFile(file.replace(/\.jsonl$/, '.meta.json'), 'utf8'));
    return { agentType: m.agentType ?? null, spawnDepth: m.spawnDepth ?? null };
  } catch {
    return { agentType: null, spawnDepth: null };
  }
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function rowOf(j, rel, meta, prevTs) {
  const m = j.message;
  const u = m.usage || {};
  const cc = u.cache_creation || {};
  const ts = j.timestamp || null;
  const t = ts ? Date.parse(ts) : NaN;
  const input = num(u.input_tokens);
  const cacheWrite = num(u.cache_creation_input_tokens);
  const cacheRead = num(u.cache_read_input_tokens);
  return {
    ts,
    session: j.sessionId ?? null,
    transcript: rel.split(path.sep).join('/'),
    cwd: j.cwd ?? null,
    branch: j.gitBranch ?? null,
    subagent: Boolean(j.isSidechain || meta),
    agentId: j.agentId ?? null,
    agentType: meta ? meta.agentType : null,
    spawnDepth: meta ? meta.spawnDepth : null,
    attributionAgent: j.attributionAgent ?? null,
    attributionPlugin: j.attributionPlugin ?? null,
    model: m.model ?? null,
    requestedModel: j.requestedModel ?? null,
    effort: j.effort ?? null,
    speed: u.speed ?? null,
    tier: u.service_tier ?? null,
    version: j.version ?? null,
    entrypoint: j.entrypoint ?? null,
    msg: m.id ?? null,
    req: j.requestId ?? null,
    stop: m.stop_reason ?? null,
    input,
    cacheWrite,
    cacheWrite5m: num(cc.ephemeral_5m_input_tokens),
    cacheWrite1h: num(cc.ephemeral_1h_input_tokens),
    cacheRead,
    output: num(u.output_tokens),
    thinking: num(u.output_tokens_details?.thinking_tokens),
    context: input + cacheWrite + cacheRead,
    webSearch: num(u.server_tool_use?.web_search_requests),
    webFetch: num(u.server_tool_use?.web_fetch_requests),
    thinkingMs: typeof j.thinkingDurationMs === 'number' ? j.thinkingDurationMs : null,
    gapMs: Number.isFinite(t) && prevTs ? t - prevTs : null,
    tools: [],
    shell: [],
    spawned: [],
  };
}

/**
 * Reads `file` from `from` a chunk at a time, each read awaited so the daemon keeps serving,
 * calling onLine(buffer, startOffset) for every complete line. Returns the offset just past the
 * last complete line, so a half-written one is read whole next time.
 */
async function readLines(file, from, onLine) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const chunk = Buffer.allocUnsafe(CHUNK);
    let carry = [];
    let carryStart = from;
    let pos = from;
    for (;;) {
      const { bytesRead: n } = await handle.read(chunk, 0, CHUNK, pos);
      if (n <= 0) break;
      let lineStart = 0;
      for (let i = chunk.indexOf(NL, 0); i >= 0 && i < n; i = chunk.indexOf(NL, i + 1)) {
        const piece = chunk.subarray(lineStart, i);
        onLine(carry.length ? Buffer.concat([...carry, piece]) : piece, carry.length ? carryStart : pos + lineStart);
        carry = [];
        lineStart = i + 1;
      }
      if (lineStart < n) {
        if (!carry.length) carryStart = pos + lineStart;
        carry.push(Buffer.from(chunk.subarray(lineStart, n)));
      }
      pos += n;
    }
    return carry.length ? carryStart : pos;
  } finally {
    await handle.close();
  }
}

async function collectFile(file, rel, state, { now, settleMs, notBefore }, emit) {
  let stat;
  try {
    stat = await fs.promises.stat(file);
  } catch {
    return;
  }
  const prev = state[rel] || { offset: 0, lastTs: 0 };
  if (stat.size < prev.offset) Object.assign(prev, { offset: 0, lastTs: 0 }); // rewritten: start over
  if (stat.size === prev.offset) {
    state[rel] = prev;
    return;
  }

  const meta = await subagentMeta(file);
  let pending = null; // the call whose lines are still arriving
  let pendingKey = '';
  let pendingStart = prev.offset;
  let lastTs = prev.lastTs;

  const flush = () => {
    if (!pending) return;
    const t = Date.parse(pending.ts || '');
    // A call from before the switch was last turned on was spent while it was off (ADR 0043).
    if (!(notBefore && t < notBefore)) emit(pending);
    if (Number.isFinite(t)) lastTs = t;
    pending = null;
  };

  const end = await readLines(file, prev.offset, (buf, start) => {
    if (buf.indexOf(USAGE) < 0) return;
    let j;
    try {
      j = JSON.parse(buf.toString('utf8'));
    } catch {
      return;
    }
    const m = j?.message;
    if (!m?.usage || m.model === '<synthetic>') return;
    const key = `${m.id || ''}|${j.requestId || ''}`;
    if (pending && pendingKey === key && key !== '|') {
      addLabels(m.content, pending); // a later block of the same call
      return;
    }
    flush();
    pending = rowOf(j, rel, meta, lastTs);
    pendingKey = key;
    pendingStart = start;
    addLabels(m.content, pending);
  });

  if (pending && now - stat.mtimeMs >= settleMs) flush();
  state[rel] = { offset: pending ? pendingStart : end, lastTs };
}

/**
 * One collection: every call written since the last, appended to the month files, then the
 * offsets that say so. Rows first: a crash between the two repeats rows (each carries `msg` and
 * `req` to dedupe on) and never loses one. Resolves to `{ transcripts, rows, ms }`.
 */
export async function collectCalls({
  projectsRoot = defaultProjects(),
  root = storeDir(),
  now = Date.now(),
  settleMs = SETTLE_MS,
  notBefore = 0,
} = {}) {
  const started = Date.now();
  privateDir(callLogDir(root));
  const statePath = path.join(root, 'calls/state.json');
  let state = {};
  try {
    state = JSON.parse(await fs.promises.readFile(statePath, 'utf8')).files || {};
  } catch {
    // First collection, or a state file lost: everything is read again.
  }

  const byMonth = new Map();
  let rows = 0;
  const emit = (row) => {
    const month = /^\d{4}-\d{2}/.test(row.ts || '') ? row.ts.slice(0, 7) : 'undated';
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(JSON.stringify(row));
    rows++;
  };

  const files = await transcripts(projectsRoot);
  for (const file of files) {
    try {
      await collectFile(file, path.relative(projectsRoot, file), state, { now, settleMs, notBefore }, emit);
    } catch (err) {
      console.error(`[deck] call log: skipped ${path.basename(file)}: ${err?.code || err?.message}`);
    }
  }

  for (const [month, lines] of byMonth) await fs.promises.appendFile(path.join(root, `calls/calls-${month}.jsonl`), lines.join('\n') + '\n');
  const tmp = `${statePath}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify({ files: state }));
  await fs.promises.rename(tmp, statePath);
  const summary = { transcripts: files.length, rows, ms: Date.now() - started };
  await fs.promises.appendFile(path.join(root, 'calls/runs.jsonl'), JSON.stringify({ at: new Date(started).toISOString(), ...summary }) + '\n');
  return summary;
}

/**
 * Collects at every half-hour boundary until stopped, in the daemon only (ADR 0043 L1). The switch
 * is read at every tick: off collects nothing, and a call made before it was last turned on is
 * never written. A tick still reading when the next is due skips it; the offsets carry the rest.
 * `now` and `schedule` are stubbed by tests; a fired tick returns its collection.
 */
export function startCallLog({ now = Date.now, schedule = setTimeout, projectsRoot } = {}) {
  let stopped = false;
  let running = false;
  let timer = null;
  const arm = (afterMs) => {
    const due = (Math.floor(afterMs / WINDOW_MS) + 1) * WINDOW_MS;
    timer = schedule(() => {
      if (stopped) return undefined;
      arm(Math.max(now(), due));
      const usage = readUsageSwitch();
      if (!usage.enabled || running) return undefined;
      running = true;
      const notBefore = Date.parse(usage.at) || 0;
      return collectCalls({ projectsRoot, now: now(), notBefore })
        .catch((err) => console.error(`[deck] call log: ${err?.message ?? err}`))
        .finally(() => {
          running = false;
        });
    }, due - now());
    timer.unref?.();
  };
  arm(now());
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
