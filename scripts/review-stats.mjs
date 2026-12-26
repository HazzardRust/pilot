/**
 * `pilot review-stats`: what each reviewer found and what it cost (code-review-overhaul spec 15,
 * A5). Reads the `Review:` and `Reviewed-by:` trailers of `git log` and joins the calls log
 * (`~/.claude/pilot/calls`) on each row's `agentId`; one row per reviewer type, before and after
 * the first `pilot:bug-finder` row. A slice from before the rows existed carries only
 * `Reviewed-by:`: its verdicts are counted, its tokens joined by reviewer type and month, and a
 * note says so. A private run's `Review:` rows are read from its record in the run store. Local only: git and files on disk, no network, no transcripts.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { callLogDir } from '../deck/call-log.mjs';
import { isWindows } from '../hooks/lib/platform.js';
import { storedRecords } from './plan-home.mjs';

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'PRE-EXISTING'];
// One row per reviewer spawn (S13): `<reviewer> <agentId> <C>/<H>/<M>/<L>/<P> <confirmed> <refuted> <fixed> <argued>`.
// A reviewer and an agent id are printable words and the rest are counts, so no other author's
// trailer reaches the terminal as an escape. S6's per-finding rows never reached git: they are malformed.
const COUNT = '(\\d{1,4})';
const ROW = new RegExp(`^Review: ([\\w.:-]+) ([\\w-]+) ${SEVERITIES.map(() => COUNT).join('/')} ${COUNT} ${COUNT} ${COUNT} ${COUNT}$`);
// Older slices carry a bare `Reviewed-by: <reviewer>` with no verdict: still a spawn.
const VERDICT = /^Reviewed-by: ([\w.:-]+?)(?:: (.*))?$/;
const BUG_FINDER = 'pilot:bug-finder';
const VALIDATOR = 'validator';
/** A reviewer named without its plugin (`typescript-reviewer`, QA-F1) is the pilot's type; `validator` stays bare. */
const qualified = (reviewer) => (reviewer === VALIDATOR || reviewer.includes(':') ? reviewer : `pilot:${reviewer}`);
/** One `Review:` line read by the row grammar, its reviewer named in full; null when it does not follow it. */
export function reviewRow(line) {
  const m = ROW.exec(line);
  if (!m) return null;
  const [confirmed, refuted, fixed, argued] = m.slice(3 + SEVERITIES.length).map(Number);
  const counts = Object.fromEntries(SEVERITIES.map((s, k) => [s, Number(m[3 + k])]));
  return { reviewer: qualified(m[1]), agentId: m[2], counts, confirmed, refuted, fixed, argued };
}
const REPEAT = /^chore\([^)]+\): run record$|^Merge base /;
export const CALLS_FILE = /^calls-\d{4}-\d{2}\.jsonl$/;

const zero = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0 });
const add = (sum, t) => {
  for (const k of Object.keys(sum)) sum[k] += t[k];
};

function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
}

/** The commits since `since` (all, without it), oldest first, each with its trailer lines. */
function commitsOf(root, since) {
  const range = ['HEAD'];
  if (since !== undefined) {
    let sha;
    try {
      sha = git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${since}^{commit}`]).trim();
    } catch {
      throw Object.assign(new Error(`pilot review-stats: ${since} is not a commit here`), { code: 'BAD_REF' });
    }
    range[0] = `${sha}..HEAD`;
  }
  const log = git(root, ['log', '--reverse', '--format=%H%x1f%cI%x1f%s%x1f%(trailers:only,unfold)%x1e', ...range, '--']);
  return log.split('\x1e').map((s) => s.trim()).filter(Boolean).map((record) => {
    const [sha, date, subject, trailers = ''] = record.split('\x1f');
    return { sha, subject, month: new Date(date).toISOString().slice(0, 7), lines: trailers.split('\n').map((l) => l.trim()).filter(Boolean) };
  });
}

/** A path as compared: `/` for `\`, no trailing slash, lower case on Windows. */
const comparable = (p) => {
  const s = String(p).replace(/\\/g, '/').replace(/\/+$/, '');
  return isWindows() ? s.toLowerCase() : s;
};

/**
 * The repository's checkouts, as `git worktree list` names them: the main one and each worktree.
 * A worktree removed since is not listed, but a subagent's call carries its session's cwd,
 * which for a piloted feature is the main checkout (410 of 415 reviewer agents in calls-2026-12).
 */
function checkoutsOf(root) {
  return git(root, ['worktree', 'list', '--porcelain']).split('\n')
    .filter((l) => l.startsWith('worktree ')).map((l) => comparable(l.slice('worktree '.length).trim())).filter(Boolean);
}

/** Each subagent in the calls log: its type, the month and cwd of its first call and its token totals. */
function readCalls(callsDir, notes) {
  const byAgent = new Map();
  if (!fs.existsSync(callsDir)) {
    notes.push(`no calls log at ${callsDir}: tokens are 0`);
    return byAgent;
  }
  let unreadable = 0;
  for (const name of fs.readdirSync(callsDir).filter((n) => CALLS_FILE.test(n)).sort()) {
    for (const line of fs.readFileSync(path.join(callsDir, name), 'utf8').split('\n')) {
      if (!line.includes('"agentId":"')) continue;
      let call;
      try {
        call = JSON.parse(line);
      } catch {
        unreadable += 1;
        continue;
      }
      if (typeof call.agentId !== 'string') continue;
      let agent = byAgent.get(call.agentId);
      if (!agent) {
        agent = { type: call.agentType ?? null, month: String(call.ts ?? '').slice(0, 7), cwd: comparable(call.cwd ?? ''), tokens: zero() };
        byAgent.set(call.agentId, agent);
      }
      add(agent.tokens, {
        input: Number(call.input) || 0,
        cacheWrite: Number(call.cacheWrite) || 0,
        cacheRead: Number(call.cacheRead) || 0,
        output: Number(call.output) || 0,
      });
    }
  }
  if (unreadable) notes.push(`${unreadable} calls log lines were not JSON and were skipped`);
  return byAgent;
}

/**
 * Per reviewer and era: spawns, findings by severity, confirmed, refuted, fixed, argued, the
 * `Reviewed-by:` verdicts by first word, and tokens. `since`, a ref, limits it to the commits after
 * it; a ref that is no commit throws with `code: 'BAD_REF'`.
 */
export function reviewStats({ root, callsDir, since }) {
  const notes = [];
  const seenRows = new Set();
  const slices = [];
  let malformed = 0;
  // A private run's commits carry no `Review:` line: they are in its record (private-run-files L10).
  const stored = new Map(storedRecords(root).map((record) => [record.slug, record.trailers]));
  const recordedRows = (subject) => {
    const [, slug, slice] = /^feat\(([^)]+)\): (S\d+\w*)\b/.exec(subject) ?? [];
    const lines = stored.get(slug)?.[slice]?.lines;
    return Array.isArray(lines) ? lines.map(String).filter((l) => l.startsWith('Review: ')) : [];
  };
  for (const commit of commitsOf(root, since)) {
    // Integrate's run-record commit (`chore(<slug>): run record`) and its base merge (`Merge base
    // <ref>`) repeat the slice's lines: the slice is counted at its own commit only.
    if (REPEAT.test(commit.subject)) continue;
    let rowLines = commit.lines.filter((l) => l.startsWith('Review: '));
    if (!rowLines.length) rowLines = recordedRows(commit.subject);
    const verdictLines = commit.lines.filter((l) => l.startsWith('Reviewed-by: '));
    if (!rowLines.length && !verdictLines.length) continue;
    const rows = [];
    for (const line of rowLines) {
      const row = reviewRow(line);
      if (!row) malformed += 1;
      else if (!seenRows.has(line)) {
        seenRows.add(line);
        rows.push(row);
      }
    }
    const verdicts = verdictLines.map((l) => VERDICT.exec(l)).filter(Boolean).map((m) => ({ reviewer: qualified(m[1]), word: (/[A-Za-z]+/.exec((m[2] ?? '').replace(/^verdict:?\s*/i, ''))?.[0] ?? '?').toLowerCase() }));
    slices.push({ month: commit.month, rows, verdicts });
  }
  if (malformed) notes.push(`${malformed} Review: rows did not follow the row grammar and were skipped`);

  // The after era starts at the first slice the bug finder reviewed, by a row or by its verdict alone.
  const firstAfter = slices.findIndex((s) => [...s.rows, ...s.verdicts].some((r) => r.reviewer === BUG_FINDER));
  const stats = new Map();
  const statOf = (reviewer, era) => {
    const k = `${era}\0${reviewer}`;
    if (!stats.has(k)) stats.set(k, { reviewer, era, ids: new Set(), oldSpawns: 0, months: new Set(), findings: {}, confirmed: 0, refuted: 0, fixed: 0, argued: 0, verdicts: {} });
    return stats.get(k);
  };
  let legacy = 0;
  slices.forEach((slice, i) => {
    const era = firstAfter >= 0 && i >= firstAfter ? 'after' : 'before';
    if (!slice.rows.length) legacy += 1;
    for (const r of slice.rows) {
      const s = statOf(r.reviewer, era);
      s.ids.add(r.agentId);
      // A validator checks a finding already counted under its reviewer: its row is the spawn and the outcome.
      if (r.reviewer !== VALIDATOR) {
        for (const sev of SEVERITIES) if (r.counts[sev]) s.findings[sev] = (s.findings[sev] ?? 0) + r.counts[sev];
      }
      for (const k of ['confirmed', 'refuted', 'fixed', 'argued']) s[k] += r[k];
    }
    const withRows = new Set(slice.rows.map((r) => r.reviewer));
    for (const v of slice.verdicts) {
      const s = statOf(v.reviewer, era);
      s.verdicts[v.word] = (Object.hasOwn(s.verdicts, v.word) ? s.verdicts[v.word] : 0) + 1;
      if (!withRows.has(v.reviewer)) {
        s.oldSpawns += 1;
        s.months.add(slice.month);
      }
    }
  });
  if (legacy) notes.push(`${legacy} slices carry only Reviewed-by: their rows were not recorded, so findings are not counted and tokens are joined by reviewer type and month`);

  const calls = readCalls(callsDir, notes);
  // A type-and-month join takes only this repository's calls: a call's cwd is a checkout of it or inside one.
  const checkouts = checkoutsOf(root);
  const ours = (agent) => checkouts.some((dir) => agent.cwd === dir || agent.cwd.startsWith(`${dir}/`));
  const joined = new Set([...stats.values()].flatMap((s) => [...s.ids]));
  const claimed = new Set();
  let unlogged = 0;
  const unjoined = [];
  const rows = [...stats.values()]
    .sort((a, b) => (a.era === b.era ? (a.reviewer < b.reviewer ? -1 : a.reviewer > b.reviewer ? 1 : 0) : a.era === 'before' ? -1 : 1))
    .map((s) => {
      const tokens = zero();
      for (const id of s.ids) {
        const agent = calls.get(id);
        if (agent) add(tokens, agent.tokens);
        else unlogged += 1;
      }
      const old = zero();
      for (const month of s.months) {
        // A reviewer type's month is counted once, in the first era that claims it.
        if (claimed.has(`${s.reviewer}\0${month}`)) continue;
        claimed.add(`${s.reviewer}\0${month}`);
        for (const [id, agent] of calls) if (agent.type === s.reviewer && agent.month === month && !joined.has(id) && ours(agent)) add(old, agent.tokens);
      }
      // Spawns from before the rows that joined nothing are said, never a silent 0.
      if (s.oldSpawns && Object.values(old).every((n) => n === 0)) unjoined.push(s);
      add(tokens, old);
      const { reviewer, era, findings, confirmed, refuted, fixed, argued, verdicts } = s;
      return { reviewer, era, spawns: s.ids.size + s.oldSpawns, findings, confirmed, refuted, fixed, argued, verdicts, tokens };
    });
  // With no calls log at all, its own note already says every token is 0.
  if (unjoined.length && calls.size) {
    const spawns = unjoined.reduce((n, s) => n + s.oldSpawns, 0);
    notes.push(`${unjoined.map((s) => `${s.reviewer} ${s.era}`).join(', ')}: tokens 0 for the ${spawns} spawns from before the rows: no tokens of that type and month in the calls log, or the other era counted the month`);
  }
  if (unlogged && calls.size) notes.push(`${unlogged} recorded agent ids are not in the calls log yet (it is written on the half-hour tick): their tokens are 0`);
  return { rows, notes };
}

const SHORT = { CRITICAL: 'CRIT', HIGH: 'HIGH', MEDIUM: 'MED', LOW: 'LOW', 'PRE-EXISTING': 'PRE' };

function table(rows) {
  const head = ['reviewer', 'era', 'spawns', ...SEVERITIES.map((s) => SHORT[s]), 'confirmed', 'refuted', 'fixed', 'argued', 'input', 'cacheWrite', 'cacheRead', 'output', 'verdicts'];
  const body = rows.map((r) => [
    r.reviewer, r.era, r.spawns, ...SEVERITIES.map((s) => r.findings[s] ?? 0), r.confirmed, r.refuted, r.fixed, r.argued,
    r.tokens.input, r.tokens.cacheWrite, r.tokens.cacheRead, r.tokens.output,
    Object.entries(r.verdicts).map(([w, n]) => `${w} ${n}`).join(', ') || '-',
  ].map(String));
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  return [head, ...body].map((cells) => cells.map((c, i) => (i === cells.length - 1 ? c : c.padEnd(widths[i]))).join('  ')).join('\n');
}

/** `pilot review-stats [--since <ref>] [--json]`: exit 0, 2 on a bad ref or argument, 1 when git fails. */
export function main(argv, { cwd = process.cwd(), callsDir = callLogDir(), out = process.stdout, err = process.stderr } = {}) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { since: { type: 'string' }, json: { type: 'boolean' } }, strict: true }));
  } catch (e) {
    err.write(`usage: pilot review-stats [--since <ref>] [--json]\n${e.message}\n`);
    return 2;
  }
  let stats;
  try {
    stats = reviewStats({ root: cwd, callsDir, since: values.since });
  } catch (e) {
    err.write(`${e.code === 'BAD_REF' ? e.message : `pilot review-stats: ${e.message}`}\n`);
    return e.code === 'BAD_REF' ? 2 : 1;
  }
  if (values.json) {
    out.write(`${JSON.stringify(stats, null, 2)}\n`);
    return 0;
  }
  const lines = [table(stats.rows)];
  if (!stats.rows.some((r) => r.reviewer === VALIDATOR)) lines.push('validators: 0');
  for (const note of stats.notes) lines.push(`note: ${note}`);
  out.write(`${lines.join('\n')}\n`);
  return 0;
}
