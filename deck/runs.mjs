/**
 * What a run is, and whether its session is still there.
 *
 * A run is one piloted feature in one repository: the session Claude Code is
 * running, identified by the repository it sits in and the pid of the stdio
 * client that registered it. L3 says several runs share one deck, so the deck
 * has to be able to say which sessions are live — otherwise every session that
 * was ever opened stays on the page for ever.
 *
 * Liveness is the session's pid, asked of the operating system at the moment
 * the question is put. That is deliberately the cheapest answer that works on
 * Windows as well as POSIX: no heartbeat to keep alive, no timer in the daemon,
 * no state to expire, and a session that is killed hard (which is how a Claude
 * Code session usually ends) disappears from the deck without having had to say
 * goodbye. Pids are reused, though, and the answer gates more than a row on a
 * page: `pilot update` refuses while a run is live, a hook treats any session in
 * a live run's repository as the pilot's, and the repository's tab cannot be
 * removed. After a reboot a dead run's pid can belong to a system service for
 * days (issue #252). So a live pid is the run's only if that process started no
 * later than the run did: the pid is the stdio client's, which is up before it
 * registers, so a process that started afterwards is somebody else's. The start
 * comes from the process table once per run and pid, and is remembered, because
 * a process's start never changes and reading the table on Windows costs a
 * PowerShell.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isPilotName } from '../scripts/pilot-branch.mjs';
import { testRunsFor } from '../scripts/test-ledger.mjs';
import { MAX_SLICE_TRAILERS, trailerRefusal } from '../scripts/trailers.mjs';
import { findCredential } from './credential.mjs';
import { MAX_HUMAN_STEPS, MAX_HUMAN_STEP_CHARS, MAX_REPORT_CHARS, isOneLine } from './items-bounds.mjs';
import { processTable } from './procs.mjs';
import { TimesRefusal, agentRows, agentTimes } from './run-times.mjs';
import { MAX_STATE_CHARS } from './status.mjs';
import { MAX_FEATURE_CHARS, MAX_FINDINGS, MAX_SLUG_CHARS } from './tools.mjs';
import { humanStepGap } from './walkthrough-shape.mjs';

/**
 * The most runs the deck will keep. Dead runs are dropped on every
 * registration, so this only binds if sessions leak faster than they are
 * replaced — and a deck page listing hundreds of rows would be useless anyway.
 */
export const MAX_RUNS = 32;

/** What a session key may be: a UUID is 36 of these, so the length is room, not a target. */
const SESSION_KEY = /^[\w-]{1,200}$/;

/**
 * The longest name the pilot may give its run. The number lives in `tools.mjs`
 * because the schema that advertises the field has to carry it too, and that
 * file is the one below both halves of the deck; it is re-exported here because
 * this is the module that decides what a run is called (D9 of run-tabs).
 */
export { MAX_FEATURE_CHARS };

/** Refusal of a run that is not one. Its own class so the store can rewrap it. */
export class RunRefusal extends Error {
  constructor(message) {
    super(message);
    this.name = 'RunRefusal';
  }
}

/** `fn()`, its times refusal answered as the record's own, so the store rewraps it the same way. */
function asRunRefusal(fn) {
  try {
    return fn();
  } catch (err) {
    throw err instanceof TimesRefusal ? new RunRefusal(err.message) : err;
  }
}

/**
 * The short name the page shows. `path.basename` is wrong for a bare drive or a
 * root, both of which give '' — in that case the whole path is the best name
 * there is.
 *
 * The trailing-separator strip is deliberately kept although no test can kill it:
 * `path.basename` already ignores separators native to the platform, so on Windows
 * this changes nothing, and the case it does change — a backslash-terminated path
 * read on POSIX — cannot arise while `repo` comes from the session's own `cwd`.
 * It stays as the cheap guard it is; a mutation run reporting it is right, and
 * removing it would trade a dead line for a platform-dependent one.
 */
export function runName(repo) {
  return path.basename(repo.replace(/[\\/]+$/, '')) || repo;
}

/**
 * The name the pilot gives its run, trimmed, or the refusal that says which
 * rule it broke. This lives here because this module owns what a run is called
 * (D9 of run-tabs): `runName` is the fallback the pilot is overriding, and the two answers
 * to "what does this tab say" belong side by side.
 *
 * A name that was sent but says nothing is refused rather than read as "go back
 * to the directory name", exactly as an empty `after` is refused rather than
 * read as "this slice comes first": leaving the field out is how the pilot says
 * that, and a blank one is the pilot meaning something it did not type. An
 * over-long one is refused rather than cut down, because a tab ending in an
 * ellipsis is a name the user cannot read and the pilot cannot tell was
 * shortened.
 */
export function featureName(feature) {
  if (typeof feature !== 'string') throw new RunRefusal('feature must be a string');
  const text = feature.trim();
  if (text === '') {
    throw new RunRefusal(
      'feature must name what this run is building; it is what the tab reads. ' +
        'Leave it out to keep the name the run already has.',
    );
  }
  if (text.length > MAX_FEATURE_CHARS) {
    throw new RunRefusal(
      `that feature name is longer than a tab (${MAX_FEATURE_CHARS} characters). ` +
        'The strip is read at a glance; name the feature, not what it does.',
    );
  }
  return text;
}

// "The same directory" is spelled once on the daemon's side, in `items.mjs`
// (L13); re-exported here because this is where its callers have always found it.
export { repoKey, sameRepo } from './items.mjs';

/** The repository a checkout belongs to: itself, or the one a worktree's `.git` file names. */
export function repoOf(dir) {
  try {
    const marker = path.join(dir, '.git');
    if (fs.statSync(marker).isDirectory()) return dir;
    const named = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(marker, 'utf8'))?.[1];
    // Resolved before it is read, so a `..` cannot walk one repository's path off to another's.
    const gitdir = named ? path.resolve(dir, named).replace(/\\/g, '/') : '';
    const at = gitdir.lastIndexOf('/.git/worktrees/');
    return at === -1 ? null : gitdir.slice(0, at);
  } catch {
    return null;
  }
}

/** One run, validated. The caller supplies the identity; the deck supplies the id. */
export function newRun({ repo, pid, session, now = new Date() }) {
  if (typeof repo !== 'string' || repo.trim() === '') {
    throw new RunRefusal('repo must be the path of the repository the session is in');
  }
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new RunRefusal(`pid must be the session's process id, not ${JSON.stringify(pid)}`);
  }
  // The key the client minted once (session-row A1). Absent from an older client, which
  // is replaced as before (L2); never echoed back in a refusal.
  if (session !== undefined && (typeof session !== 'string' || !SESSION_KEY.test(session))) {
    throw new RunRefusal('session must be the key this session minted: 1-200 letters, digits, - or _');
  }

  // One moment, written twice: a run that has just registered was last seen
  // registering, which is the first activity it has (D12).
  const at = now.toISOString();
  return {
    id: `run_${crypto.randomBytes(6).toString('hex')}`,
    repo,
    name: runName(repo),
    pid,
    startedAt: at,
    lastSeenAt: at,
    ...(session === undefined ? {} : { session }),
  };
}

/**
 * Whether that process is still there. Signal 0 performs the permission and
 * existence checks without delivering anything, on Windows as on POSIX. EPERM
 * means the process exists and belongs to someone else, which is still alive.
 */
export function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/**
 * How far after a run's `startedAt` its pid's process may have started and still
 * be the session that registered it: clock skew, and macOS `etime` counts whole
 * seconds. The same slack as a landing's child (`land-child.mjs`).
 */
const START_SLACK_MS = 60_000;

/** How long one read of the host's process table answers for: each read on Windows starts a PowerShell. */
const TABLE_REUSE_MS = 10_000;

/** How long a process table that failed to read is not asked again. */
const TABLE_RETRY_MS = 60_000;

/**
 * Whether a run's pid is its own process, by `<pid> <startedAt>`: true while it
 * is, false once it is another's. A process's start never changes, so neither
 * answer does while the pid stays alive; an entry is dropped when the pid is
 * found dead.
 */
const ownerVerdicts = new Map();

const ownerKey = (run) => `${run.pid} ${run.startedAt}`;

/**
 * Records that `run`'s pid is its session: the store calls it as the session
 * registers, when the pid has just spoken for itself. Runs this process saw
 * register never cost a table read.
 */
export function vouchFor(run, verdicts = ownerVerdicts) {
  verdicts.set(ownerKey(run), true);
}

const hostTableState = { rows: null, at: -Infinity, failedAt: -Infinity };

/**
 * The host's process table, one read shared for `TABLE_REUSE_MS` (ages moved on
 * by the time since it was read) and not asked again for `TABLE_RETRY_MS` after
 * it fails.
 */
function hostTable() {
  const now = Date.now();
  if (now - hostTableState.failedAt < TABLE_RETRY_MS) throw new Error('the process table failed to read a moment ago');
  if (now - hostTableState.at >= TABLE_REUSE_MS) {
    try {
      hostTableState.rows = processTable();
      hostTableState.at = Date.now();
    } catch (err) {
      hostTableState.failedAt = Date.now();
      throw err;
    }
  }
  const moved = (Date.now() - hostTableState.at) / 1000;
  return hostTableState.rows.map((row) => ({ ...row, ageS: row.ageS + moved }));
}

/**
 * Whether a run's session is still up: its pid alive, asked now and never
 * stored, and that process started no later than the run did (plus slack). The
 * pid is the stdio client's, which is up before it registers, so a process that
 * started afterwards is one the system handed the number to after the session
 * died (issue #252).
 *
 * The start is found the cheapest way that answers: a run that began before the
 * machine last booted is gone without asking anything; this process knows its
 * own start; a run this process saw register is vouched for; only then is the
 * process table read, once per pid and run.
 *
 * Each way the table cannot decide fails towards live, which was the answer
 * before the start check existed: a table that cannot be read, a pid missing
 * from it, or a `startedAt` that is not a date. Failing the other way would turn
 * off a real run's Stop gate on the strength of a broken query; this way the
 * worst case is the one #252 reported, and only while the table stays
 * unreadable. Those answers are not remembered, so a later question asks again.
 */
export function isLive(
  run,
  { alive = isRunning, table = hostTable, now = Date.now(), bootedAt = now - os.uptime() * 1000, self = process, verdicts = ownerVerdicts } = {},
) {
  const key = ownerKey(run);
  if (!alive(run.pid)) {
    verdicts.delete(key);
    return false;
  }
  const known = verdicts.get(key);
  if (known !== undefined) return known;
  const started = Date.parse(run.startedAt);
  if (Number.isNaN(started)) return true;
  const startedBy = (processStart) => {
    const verdict = processStart <= started + START_SLACK_MS;
    verdicts.set(key, verdict);
    return verdict;
  };
  if (started + START_SLACK_MS < bootedAt) return startedBy(bootedAt);
  if (run.pid === self.pid) return startedBy(now - self.uptime() * 1000);
  let rows;
  try {
    rows = table();
  } catch {
    return true;
  }
  const row = rows.find((p) => p.pid === run.pid);
  if (!row || !Number.isFinite(row.ageS)) return true;
  return startedBy(now - row.ageS * 1000);
}

/** The runs whose sessions are still up, in the order they were registered: one table read between them, if any. */
export function liveRuns(runs, { table = hostTable, ...rest } = {}) {
  let rows;
  const once = () => (rows ??= table());
  return runs.filter((run) => isLive(run, { ...rest, table: once }));
}

/**
 * How long a run may say nothing before the deck stops serving it (spec 7).
 * Measured from its last activity rather than from when it started, because a
 * run three days into one feature is the most alive a run gets (D12).
 */
export const STALE_AFTER_MS = 48 * 60 * 60 * 1000;

/**
 * A stamp, or nothing at all. Only a string is one: the deck writes ISO strings
 * and nothing else, so a number, a null or an object in that field is a file
 * somebody edited by hand — and `Date.parse` reads the number `0` as the year
 * 2000, which would age a live run out on the strength of a field it never
 * wrote.
 */
const stampOf = (value) => (typeof value === 'string' ? value : '');

/**
 * When this run was last heard from. A run stored before this slice carries no
 * `lastSeenAt`: there is no migration in this feature and the store is not
 * rewritten to add one, so the moment it registered is the only activity it has
 * ever recorded and it is timed from that.
 */
const lastSeenOf = (run) => stampOf(run.lastSeenAt) || stampOf(run.startedAt);

/**
 * Whether the deck has stopped serving this run: two days of silence, or the
 * user taking it off the page by hand. Both of those are the one word the
 * glossary spells **stale**, and neither of them is *ended* — that is the pid,
 * which `isRunning` above answers and this does not touch (D12).
 *
 * A stamp this process cannot read is not stale. `Date.parse` gives NaN for
 * anything that is not a date and for the empty string `stampOf` falls back to,
 * and every comparison with NaN is false, so a run the deck cannot time stays on
 * the page for the pid check to judge rather than vanishing on the strength of a
 * field nobody can read.
 *
 * At exactly 48 hours it is gone, because the spec's sentence is that a run with
 * no activity for 48 h disappears. The millisecond either side of that is not
 * something a test constructs — `freshRuns` reads the clock itself — so the
 * comparison is written the way the sentence reads rather than the other way.
 */
function isStale(run, now) {
  if (run.dismissedAt) return true;
  return now - Date.parse(lastSeenOf(run)) >= STALE_AFTER_MS;
}

/**
 * The runs the deck still serves, in the order they were registered. One `now`
 * for the whole list, so two runs a millisecond either side of the bound are
 * judged against the same moment.
 */
export function freshRuns(runs) {
  const now = Date.now();
  return runs.filter((run) => !isStale(run, now));
}

/**
 * The run record (L5, L19 of run-record, ADR 0028): the durable state of one
 * feature in one directory, which outlives every session that writes it. A run
 * is a session's registration and goes when the session does; a record is keyed
 * by the directory and the feature's slug, and is written by `deck_status`, and its
 * `qaComment` by QA's walkthrough or gate2 (deck-writes-github spec 3).
 *
 * Its fields, in the order they are stored and mirrored. Open thread ids are not
 * among them: they are derived when the record is read (L6), because a stored
 * copy goes stale the moment a thread closes. `friction` is last but one because it
 * grows: the session-start hook clips the record at 16,000 characters, and the clip
 * falls on it rather than on `next`, `finished` or `report`. `trailers` follows it, a slice's
 * recorded trailer lines, which run.json carries and the hook leaves out (evidence-trailers L2). `qaComment` stays on the deck:
 * neither the run.json mirror nor the session-start hook carries it. `principles` is last,
 * and its `report` likewise rides neither (fundamentalist-evidence L5).
 */
const RECORD_ORDER = ['slug', 'feature', 'ticket', 'branch', 'base', 'worktree', 'qa', 'artefact', 'slices', 'findings', 'humanSteps', 'report', 'next', 'finished', 'finishedAt', 'updatedAt', 'friction', 'trailers', 'qaComment', 'principles', 'gate1At', 'gate2At', 'agents'];

/** The one spelling of a clean finish: the only `finished` that chains the next ticket (L3). */
export const FINISHED_CLEAN = 'closing report posted';

/** A slug names `docs/design/<slug>/`, so it is kebab-case and nothing a path could misread. */
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Whether `word` is a slug: a string on `SLUG` of at most `MAX_SLUG_CHARS` characters. */
export const isSlug = (word) => typeof word === 'string' && word.length <= MAX_SLUG_CHARS && SLUG.test(word);

/**
 * A run's base as read (pilot-develop-line L6; audit-f14 A7): `pilot`, the concluding feature's `feat/<slug>` it is
 * chained on, or the default branch's own name a record written before landed-pr-closed may hold. It reaches git as
 * an argument, so it never starts with `-`, holds no `..` or `//`, is never `HEAD`, and ends in no `/`, `.` or
 * `.lock`; a `feat/` segment is only ever the slug form.
 */
export const RUN_BASE = new RegExp(`^(?:feat/${SLUG.source.slice(1, -1)}|(?!HEAD$)(?!(?:.*/)?feat/)(?!.*(?:\\.\\.|//|\\.lock$|[./]$))[A-Za-z0-9_][A-Za-z0-9._/-]*)$`);

/**
 * A base a record may newly take (landed-pr-closed spec 3; L4): the pilot branch, `<login>-pilot` or the legacy
 * `pilot`, or a chained `feat/<slug>`. Checked at the write only, so a record already holding another `RUN_BASE`
 * such as `main` reads as written (L3).
 */
const isWriteBase = (base) => RUN_BASE.test(base) && (isPilotName(base) || base.startsWith('feat/'));

const TICKET_ID = /^itm_[0-9a-f]+$/;

/** Who may have found a finding (fundamentalist-evidence A7). */
const FINDING_SOURCES = ['fundamentalist', 'qa', 'security', 'reviewer', 'user'];

const oneOf = (values) => (field, value) => {
  if (!values.includes(value)) throw new RunRefusal(`${field} must be one of ${values.join(', ')}`);
  return value;
};

function recordCell(field, value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RunRefusal(`${field} must say something; leave it out to keep the one the record has`);
  }
  const text = value.trim();
  if (text.length > MAX_STATE_CHARS) {
    throw new RunRefusal(`that ${field} is longer than the record keeps (${MAX_STATE_CHARS} characters)`);
  }
  return text;
}

/** A non-blank string of the report, which unlike a record field cannot be left out. */
function reportText(field, value) {
  if (typeof value !== 'string' || value.trim() === '') throw new RunRefusal(`${field} must be a non-blank string`);
  return recordCell(field, value);
}

function reportPr(field, value) {
  if (!Number.isInteger(value) || value < 1) throw new RunRefusal(`${field} must be a pull request number`);
  return value;
}

function reportSha(field, value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{7,40}$/i.test(value)) {
    throw new RunRefusal(`${field} must be a commit SHA, 7 to 40 hex characters`);
  }
  return value;
}

function reportId(field, value) {
  const id = reportText(field, value);
  if (!/^A\d+$/.test(id)) throw new RunRefusal(`${field} must be an assumed decision's id, A<n>`);
  return id;
}

/** An object of exactly `shape`'s keys, each checked; only `optional` may be left out. */
function reportObject(field, value, shape, optional = []) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RunRefusal(`${field} must be an object of ${Object.keys(shape).join(', ')}`);
  }
  const unknown = Object.keys(value).find((key) => !Object.hasOwn(shape, key));
  if (unknown !== undefined) throw new RunRefusal(`${field} has no field ${JSON.stringify(unknown)}`);
  const checked = {};
  for (const [key, check] of Object.entries(shape)) {
    if (value[key] !== undefined) checked[key] = check(`${field}.${key}`, value[key]);
    else if (!optional.includes(key)) throw new RunRefusal(`${field}.${key} is missing`);
  }
  return checked;
}

function reportList(field, value, check) {
  if (!Array.isArray(value) || value.length > MAX_FINDINGS) {
    throw new RunRefusal(`${field} must be a list of at most ${MAX_FINDINGS}`);
  }
  return value.map((entry, at) => check(`${field}[${at}]`, entry));
}

function reportSize(field, value) {
  if (!Number.isFinite(value) || value < 0) throw new RunRefusal(`${field} must be a number of thousands of tokens, 0 or more`);
  return value;
}

/** The friction rows the record keeps, newest last (yellow-lane A6). */
export const MAX_FRICTION = 40;

/**
 * One friction row (yellow-lane spec 21): a drain row `{kind: 'drain', what, size}`, or an
 * agent row `{agent, what, evidence, size?}`. A row of neither shape is refused, named.
 */
function frictionRow(field, row) {
  if (row?.kind !== undefined) {
    if (row.kind !== 'drain') throw new RunRefusal(`${field}.kind must be "drain", the one kind a friction row has`);
    return reportObject(field, row, { kind: () => 'drain', what: reportText, size: reportSize });
  }
  return reportObject(field, row, { agent: reportText, what: reportText, evidence: reportText, size: reportSize }, ['size']);
}

/** A slice key of the recorded trailer lines, `S<n>`: at most 99 slices, so the field stays bounded. */
const TRAILER_SLICE = /^S[1-9]\d?$/;

/** One slice's recorded lines, each on the trailer rule (evidence-trailers spec 4, L4). */
function trailerLines(field, lines) {
  if (!Array.isArray(lines) || lines.length > MAX_SLICE_TRAILERS) {
    throw new RunRefusal(`${field} must be a list of at most ${MAX_SLICE_TRAILERS} trailer lines`);
  }
  return lines.map((line, at) => {
    const why = trailerRefusal(line);
    if (why !== null) throw new RunRefusal(`${field}[${at}] ${why}`);
    return line;
  });
}

/** `{S<n>: {at, lines}}`: each slice's trailer lines and the tip they were reported at (evidence-trailers L2, A2). */
function trailerMap(field, value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RunRefusal(`${field} must be an object of slice keys, {"S<n>": {at, lines}}`);
  }
  const checked = {};
  for (const [slice, entry] of Object.entries(value)) {
    if (!TRAILER_SLICE.test(slice)) throw new RunRefusal(`${field}.${slice} is not a slice key, S<n>`);
    checked[slice] = reportObject(`${field}.${slice}`, entry, { at: reportSha, lines: trailerLines });
  }
  return checked;
}

/**
 * The record's trailers with a call's laid over them, per slice (evidence-trailers L5): a sent
 * slice replaces its entry whole, `lines: []` removes it, and the rest stay. Slices in number
 * order, so the mirror's bytes do not move with the order they were sent in; none left is no field.
 */
function nextTrailers(kept, given) {
  const merged = { ...(kept !== null && typeof kept === 'object' && !Array.isArray(kept) ? kept : {}) };
  for (const [slice, entry] of Object.entries(given)) {
    if (entry.lines.length === 0) delete merged[slice];
    else merged[slice] = entry;
  }
  const slices = Object.keys(merged).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  return slices.length === 0 ? undefined : Object.fromEntries(slices.map((slice) => [slice, merged[slice]]));
}

/** How many rows of each kind the closing report ranks (yellow-lane A7). */
const RANKED = 5;

/**
 * The closing report's friction (yellow-lane spec 23, L8, A7): the record's rows, never a
 * fresh list, as the top 5 agent rows and the top 5 drains, each by size (an agent row
 * without one counts as 0) and then by the record's order.
 */
export function rankFriction(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const top = (drain) => list.filter((row) => (row.kind === 'drain') === drain).sort((a, b) => (b.size ?? 0) - (a.size ?? 0)).slice(0, RANKED);
  return { agents: top(false), drains: top(true) };
}

const rowsOf = (shape) => (field, value) => reportList(field, value, (at, row) => reportObject(at, row, shape));

/** The closing report (spec 11, L10, ADR 0044): data, so every key is checked and none is free-form. */
const REPORT = {
  featurePr: (field, value) => reportObject(field, value, { number: reportPr, state: reportText, mergeSha: reportSha }, ['mergeSha']),
  slices: rowsOf({ slice: reportText, pr: reportPr, mergeSha: reportSha }),
  assumed: rowsOf({ id: reportId, decision: reportText, taken: reportText }),
  worktreesLeft: (field, value) => reportList(field, value, reportText),
};

/** A loopback deck's address: QA's scratch deck runs on this machine, and nothing else may be named. */
function loopbackUrl(field, value) {
  const text = recordCell(field, value);
  const url = URL.canParse(text) ? new URL(text) : null;
  if (url?.protocol !== 'http:' || url.username !== '' || url.password !== '' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new RunRefusal(`${field} must be the scratch deck's loopback http URL`);
  }
  return text;
}

/**
 * The one command a resumed QA may run from the record (process-records A3): the scratch start and its
 * own flags, a port of digits and a seed path of an allow-listed alphabet with no leading dash, so no
 * Bash or PowerShell expansion (`$( )`, `( )`, `@( )`, `{a,b}`, globs, quotes) survives (security review).
 */
const SCRATCH_COMMAND = /^pilot deck --scratch(?: --port \d{1,5}| --seed-(?:run|store) (?![\\/]{2})[\w.:\\/][\w.:\\/-]*)*$/;

/** A dir `startScratch` would have made: directly under the temp dir, named `pilot-scratch-…`. */
export const isScratchDir = (dir) =>
  typeof dir === 'string' && path.dirname(path.resolve(dir)) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith('pilot-scratch-');

/** QA's refs (ticket-states spec 19, process-records spec 4): branch, worktree, url, and its scratch deck's dir, pid and command. */
const QA_REFS = {
  branch: (field, value) => {
    // Never a git option when the pilot hands it to git (security review).
    const text = recordCell(field, value);
    if (text.startsWith('-')) throw new RunRefusal(`${field} must be a branch name, not an option`);
    return text;
  },
  worktree: recordCell, // an absolute worktree of the run's repository, which `deck_status` checks first
  url: loopbackUrl,
  dir: (field, value) => {
    const text = recordCell(field, value);
    if (!isScratchDir(text)) throw new RunRefusal(`${field} must be the scratch deck's own dir, a pilot-scratch-* dir in the temp dir`);
    return text;
  },
  pid: (field, value) => {
    if (!Number.isSafeInteger(value) || value < 1) throw new RunRefusal(`${field} must be the scratch deck's Windows pid, an integer above 0`);
    return value;
  },
  command: (field, value) => {
    if (typeof value !== 'string' || !SCRATCH_COMMAND.test(value)) {
      throw new RunRefusal(`${field} must be "pilot deck --scratch" with only --port, --seed-run or --seed-store and a value each`);
    }
    return value;
  },
};

/** The scratch deck's refs a record written before process-records lacks (A2). */
const QA_OPTIONAL = ['dir', 'pid', 'command'];

/**
 * One decided finding (fundamentalist-evidence L5, A3): `{source, decision, what, fixed?, notFixed?}`.
 * A kept line resolves one way, by the commit that fixed it or the reason it was not; a dropped
 * line takes neither. A string line, the shape before this one, is refused on write.
 */
function finding(field, line) {
  if (typeof line === 'string') throw new RunRefusal(`${field} must be an object {source, decision, what, fixed?, notFixed?}, not a line of text`);
  const checked = reportObject(field, line, {
    source: oneOf(FINDING_SOURCES),
    decision: oneOf(['kept', 'dropped']),
    what: recordCell,
    fixed: reportSha,
    notFixed: recordCell,
  }, ['fixed', 'notFixed']);
  if (checked.decision === 'dropped' && (checked.fixed !== undefined || checked.notFixed !== undefined)) {
    throw new RunRefusal(`${field} is dropped, so it takes neither fixed nor notFixed`);
  }
  if (checked.fixed !== undefined && checked.notFixed !== undefined) throw new RunRefusal(`${field} takes fixed or notFixed, not both`);
  return checked;
}

/** The principles report: kept whole, up to `MAX_REPORT_CHARS`. */
function principlesReport(field, value) {
  if (typeof value !== 'string' || value.trim() === '' || value.length > MAX_REPORT_CHARS) {
    throw new RunRefusal(`${field} must be the fundamentalist's report, 1 to ${MAX_REPORT_CHARS} characters`);
  }
  return value;
}

/** Whether the principles pass ran (spec 6): `{ran: true, at, report}` or `{ran: false, why}`. */
function principles(field, value) {
  if (value?.ran === true) return reportObject(field, value, { ran: () => true, at: reportSha, report: principlesReport });
  if (value?.ran === false) return reportObject(field, value, { ran: () => false, why: recordCell });
  throw new RunRefusal(`${field} must be {ran: true, at, report} or {ran: false, why}`);
}

/** A kept line with neither `fixed` nor `notFixed`; a legacy string `kept: ` line can carry neither. */
const unresolved = (line) => (typeof line === 'string' ? line.startsWith('kept: ') : line?.decision === 'kept' && line.fixed === undefined && line.notFixed === undefined);

/**
 * Refuses a clean finish that hides an unrun pass or an unfixed kept finding (spec 5, 6; A6).
 * Only the call that sends the clean finish is checked, and an abandoned finish never is.
 */
function assertCleanFinish(record) {
  if (record.principles === undefined) {
    throw new RunRefusal(`"${FINISHED_CLEAN}" needs principles: {ran: true, at, report} or {ran: false, why}`);
  }
  const open = (Array.isArray(record.findings) ? record.findings : []).filter(unresolved);
  if (open.length > 0) {
    const named = open.map((line) => JSON.stringify(typeof line === 'string' ? line : line.what)).join(', ');
    throw new RunRefusal(`"${FINISHED_CLEAN}" waits on ${open.length} kept finding${open.length === 1 ? '' : 's'} with neither fixed nor notFixed: ${named}; send findings again as objects, each kept line resolved`);
  }
}

/**
 * The ticket id a run record names (spec 4, L13): `ticket`, else the legacy key a run.json written
 * before co-pilot-tickets S5 carries in another repository.
 */
export function recordTicket(record) {
  return record.ticket ?? record.task;
}

/**
 * The record fields of one `deck_status` call, validated, or null when the call
 * names no slug and so writes no record. Only the fields the call sent come back:
 * the store keeps the rest from the record it already holds.
 */
export function recordFields({ slug, ticket, branch, base, worktree, qa, artefact, findings, principles: pass, friction, trailers, report, next, finished, agents }) {
  if (slug === undefined) {
    // A record field with no slug has no record to go in; dropping it quietly would
    // lose the pilot's next move, so it is refused like every other bad cell.
    const sent = Object.entries({ ticket, branch, base, worktree, qa, artefact, findings, principles: pass, friction, trailers, report, next, finished, agents }).find(([, v]) => v !== undefined);
    if (sent) throw new RunRefusal(`${sent[0]} belongs to the run record; send slug with it`);
    return null;
  }
  if (!isSlug(slug)) {
    throw new RunRefusal(
      `slug must be the feature's slug, lower-case words joined by hyphens and at most ` +
        `${MAX_SLUG_CHARS} characters, not ${JSON.stringify(slug)}`,
    );
  }

  const fields = { slug };
  // The ticket this record is the run of, by id: how a parked ticket finds its record (ticket-states L5).
  if (ticket !== undefined) {
    if (typeof ticket !== 'string' || !TICKET_ID.test(ticket)) throw new RunRefusal(`ticket must be the ticket's item id, not ${JSON.stringify(ticket)}`);
    fields.ticket = ticket;
  }
  if (branch !== undefined) fields.branch = recordCell('branch', branch);
  // The ref `pilot integrate` merges at every slice, so never anything git could read as an option.
  if (base !== undefined) {
    fields.base = recordCell('base', base);
    if (!isWriteBase(fields.base)) throw new RunRefusal(`base must be your pilot branch, pilot or feat/<slug>, not ${JSON.stringify(fields.base)}`);
  }
  if (worktree !== undefined) {
    // Where the daemon writes run.json (independence spec 22.2), so never a relative path.
    fields.worktree = recordCell('worktree', worktree);
    if (!path.isAbsolute(fields.worktree)) throw new RunRefusal("worktree must be the feature worktree's absolute path");
  }
  // Where the ticket's QA ran, so a reply on its walkthrough resumes QA there (ticket-states spec 19).
  if (qa !== undefined) fields.qa = reportObject('qa', qa, QA_REFS, QA_OPTIONAL);
  if (artefact !== undefined) fields.artefact = recordCell('artefact', artefact);
  if (next !== undefined) fields.next = recordCell('next', next);
  // Why the run is over, which is what stops its `deck_wait` (independence spec 20).
  if (finished !== undefined) fields.finished = recordCell('finished', finished);
  if (findings !== undefined) fields.findings = reportList('findings', findings, finding);
  if (pass !== undefined) fields.principles = principles('principles', pass);
  // A call's own rows; `nextRecord` appends them to the record's (L8).
  if (friction !== undefined) fields.friction = reportList('friction', friction, frictionRow);
  // A call's slices; `nextRecord` lays them over the record's, per slice (evidence-trailers L5).
  if (trailers !== undefined) fields.trailers = trailerMap('trailers', trailers);
  if (report?.friction !== undefined) throw new RunRefusal("report.friction is derived from the record's friction rows");
  if (report !== undefined) fields.report = reportObject('report', report, REPORT);
  // A call's agent rows, checked here and laid over the record's by agent and slice in `nextRecord` (S8).
  if (agents !== undefined) fields.agents = asRunRefusal(() => agentRows(agents));
  return fields;
}

/** `text` trimmed, when it is one line of 1-300 characters (a line or paragraph separator breaks a line to a renderer too). */
function stepLine(name, text) {
  const line = typeof text === 'string' ? text.trim() : '';
  if (line !== '' && line.length <= MAX_HUMAN_STEP_CHARS && isOneLine(line)) return line;
  throw new RunRefusal(`${name} must be one line of 1 to ${MAX_HUMAN_STEP_CHARS} characters`);
}

/**
 * `fields` with the record's human steps `kept`, `strike` marked and `step` appended as `{ text }`, its command spanned after its shell
 * (human-steps L5, A1; fewest-user-steps L3, A8), only beside a slug; at most 20 a record. A strike `{ step, why }` marks the
 * 1-based `step` `struck: why` in place, so every later step keeps its number; the why names no credential. */
export function withHumanStep(fields, kept, step, strike) {
  if (fields === null) throw new RunRefusal(`${step === undefined ? 'strike' : 'step'} belongs to the run record; send slug with it`);
  const humanSteps = [...(Array.isArray(kept) ? kept : [])];
  if (strike !== undefined) {
    const at = strike?.step;
    if (!Number.isInteger(at) || at < 1 || at > humanSteps.length) throw new RunRefusal(`strike.step must be a recorded step, 1 to ${humanSteps.length}`);
    if (humanSteps[at - 1]?.struck !== undefined) throw new RunRefusal(`step ${at} is already struck`);
    const why = stepLine('strike.why', strike.why);
    if (findCredential(why)) throw new RunRefusal('strike.why names a credential-shaped value; say why without it');
    humanSteps[at - 1] = { ...humanSteps[at - 1], struck: why };
  }
  const gap = humanStepGap(step); if (gap) throw new RunRefusal(gap);
  if (step !== undefined) humanSteps.push({ text: stepLine('step', step) });
  if (humanSteps.length > MAX_HUMAN_STEPS) throw new RunRefusal(`the record keeps at most ${MAX_HUMAN_STEPS} human steps, and it has them`);
  return { ...fields, humanSteps };
}

/**
 * The record as it is stored and mirrored: the one it replaces, overwritten by
 * what this call sent, in `RECORD_ORDER`, so the mirror's bytes do not move
 * because a field was sent in a different order. `friction` and `trailers` are the fields not
 * overwritten: the call's friction rows go after the record's, and only the newest
 * `MAX_FRICTION` are kept (yellow-lane L8, A6); the call's trailers replace only the slices it names.
 */
export function nextRecord(previous, given) {
  // A record with a next move is not finished: a later call on the same slug that
  // names one without `finished` clears it, or the run's own wait would stop.
  const kept = given.next !== undefined && given.finished === undefined ? { ...previous, finished: undefined, finishedAt: undefined } : previous;
  // When the finish was said, which a later call on the slug does not move (L5, `isSuperseded`).
  const merged = { ...kept, ...given, ...(given.finished === undefined ? {} : { finishedAt: given.updatedAt }) };
  if (given.friction !== undefined) {
    merged.friction = [...(Array.isArray(previous.friction) ? previous.friction : []), ...given.friction].slice(-MAX_FRICTION);
  }
  if (given.trailers !== undefined) merged.trailers = nextTrailers(previous.trailers, given.trailers);
  if (given.agents !== undefined) merged.agents = asRunRefusal(() => agentTimes(previous, given.agents)).agents;
  if (given.finished === FINISHED_CLEAN) assertCleanFinish(merged);
  return storedRecord(merged);
}

/**
 * `merged` as the store keeps it, in `RECORD_ORDER`; a finished record's report ranks every session's friction rows
 * (spec 23), which the caller never sends. Shared by `nextRecord` and the deck's own finish on a filled report.
 */
export function storedRecord(merged) {
  const report = merged.finished !== undefined && merged.report !== undefined ? { ...merged.report, friction: rankFriction(merged.friction) } : merged.report;
  const record = {};
  for (const field of RECORD_ORDER) {
    const value = field === 'report' ? report : merged[field];
    if (value !== undefined) record[field] = value;
  }
  return record;
}

/**
 * `record` with its feature's test-ledger rows (tested-once spec 4), read from the ledger under this
 * user's home and trimmed to what the record keeps; no `tests` when the ledger holds none for the slug.
 * A ledger that cannot be read keeps the rows the record had (`kept`), said on stderr, since a status
 * write must not fail on it.
 */
export function withTestRuns(record, kept) {
  let tests = kept;
  try {
    const rows = testRunsFor({ slug: record.slug, home: os.homedir() });
    tests = rows.length === 0 ? undefined : rows.map(({ where, branch, sha, scope, exit, minutes, at }) => ({ where, branch, sha, scope, exit, minutes, at }));
  } catch (err) {
    console.error(`[deck] the test ledger could not be read: ${err.message}`);
  }
  return tests === undefined ? record : { ...record, tests };
}
