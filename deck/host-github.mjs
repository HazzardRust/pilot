/**
 * The GitHub adapter (other-host spec 2; L1, L4, L5): **Host** over `gh`. `ghRun` is the one place a `gh`
 * process starts, behind one argv allowlist (`assertHostVerb`), so a call outside the list is refused before
 * any process starts. The call stays `execFileSync('gh', argv)`, no shell, so `pilot gh-stub` (ADR 0173)
 * intercepts it by PATH. The pilot never reads a token: `gh` keeps its own, and `signedIn` reads an exit status.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { oneLine } from './one-line.mjs';

const PR_VERBS = new Set(['create', 'edit', 'comment', 'view', 'list']);
/**
 * Flags no `pr <verb>` may carry, in any spelling: another repository (`-R`, `--repo`), a browser
 * (`-w`, `--web`) or an editor (`-e`, `--editor`). A short-flag cluster holding R, w or e (`-wR`,
 * `-w=true`) is refused whole. Values are tested too, so a value spelled like one of these is
 * refused: no caller sends one, and the refusal fails closed.
 */
const PR_REFUSED = /^-[A-Za-z]*[Rwe]|^--(?:repo|web|editor)(?:=|$)/;
/** One path segment, never `.` or `..`, so a path cannot climb out of `repos/<owner>/<repo>/`. */
const SEGMENT = '(?!\\.{1,2}/)[A-Za-z0-9_.-]+';
/** The one `gh api` write: a PATCH of an issue comment (`upsertComment`). */
const COMMENT_PATCH = new RegExp(`^repos/${SEGMENT}/${SEGMENT}/issues/comments/\\d+$`);
/** A full commit sha, lower-case hex: the only thing a checks read is by (ci-gate L1, spec 10). */
export const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
/** The one `gh api` read (ci-gate L2): this repository's latest check runs on one full sha, one page. */
const CHECK_RUNS = new RegExp(`^repos/\\{owner\\}/\\{repo\\}/commits/${FULL_SHA.source.slice(1, -1)}/check-runs\\?filter=latest&per_page=100$`);
/** The other read (cheap-suite L7): one check run's annotations, one page, where a Gate job names its tree. */
const ANNOTATIONS = /^repos\/\{owner\}\/\{repo\}\/check-runs\/\d+\/annotations\?per_page=100$/;
/** The two `gh run` calls, by their flag (self-right spec 2): re-run a run's failed jobs, and read their log. */
const RUN_FLAGS = { rerun: '--failed', view: '--log-failed' };
/**
 * `gh api` flags that take a value; any other flag is refused rather than guessed at. Never `-F`,
 * whose `@file` value reads a local file into the request.
 */
const API_VALUE_FLAGS = new Set(['-X', '--method', '-f', '--jq']);

/** True when `args` is a `gh api` call on the list: `api user`, the check-runs or annotations GET with only `--jq`, or a comment PATCH. */
function apiAllowed(args) {
  let method = null;
  let target = null;
  let sendsBody = false;
  for (let at = 1; at < args.length; at++) {
    const arg = args[at];
    if (!arg.startsWith('-')) {
      if (target !== null) return false;
      target = arg;
      continue;
    }
    if (!API_VALUE_FLAGS.has(arg) || at + 1 >= args.length) return false;
    const value = args[++at];
    if (arg === '-X' || arg === '--method') {
      if (method !== null) return false;
      method = value.toUpperCase();
    }
    if (arg === '-f') sendsBody = true;
  }
  // No `-X GET` either: a GET is `gh api`'s default only while no `-f` rides along.
  if (method === null) return (target === 'user' || CHECK_RUNS.test(target ?? '') || ANNOTATIONS.test(target ?? '')) && !sendsBody;
  return method === 'PATCH' && COMMENT_PATCH.test(target ?? '');
}

/** Throws, naming the verb, unless `args` is on the host's allowlist. */
function assertHostVerb(args) {
  if (!Array.isArray(args) || !args.every((arg) => typeof arg === 'string')) throw new Error('gh: the host takes an argv of strings');
  const [group, verb] = args;
  if (group === 'pr' && PR_VERBS.has(verb) && !args.some((arg) => PR_REFUSED.test(arg))) return;
  // `scripts/release.mjs` labels the release PR; a name must follow, never a flag.
  if (group === 'label' && verb === 'create' && args.length > 2 && !args[2].startsWith('-')) return;
  if (group === 'api' && apiAllowed(args)) return;
  if (group === 'run' && Object.hasOwn(RUN_FLAGS, verb ?? '') && args.length === 4 && /^\d+$/.test(args[2]) && args[3] === RUN_FLAGS[verb]) return;
  throw new Error(`gh ${[group, verb].filter((word) => word !== undefined).join(' ')}: not a host verb`);
}

/** The most a `gh` answer may hold: Node's own 1 MB is less than this repository's PR list, whose bodies ride along. */
const ANSWER_MOST = 256 * 1024 * 1024;

/** The `gh` runner in `cwd`: `(args) => stdout`, argv only, no shell; throws on a call off the allowlist. */
export const ghRun = (cwd) => (args, options = {}) => {
  assertHostVerb(args);
  return execFileSync('gh', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: ANSWER_MOST, ...options });
};

const CHECKS_TIMEOUT_MS = 30_000;
/** An upload that hangs ends well inside the time a whole PR write has, so the text is still written after it. */
const UPLOAD_TIMEOUT_MS = 2 * 60_000;
/** A failed run's whole log is megabytes, so it gets longer. */
const LOG_READ = { timeout: 2 * 60_000 };
const LOG_LINES = 200;
/** A line that says a test failed, as node, TAP, cargo, pytest and go say it, and how much round one is read, in all at most. */
const FAILURE = /✖ |\bnot ok \d|\bFAILED\b|\bpanicked at\b|--- FAIL/;
const [LINES_BEFORE, LINES_AFTER, FAILURE_LINES] = [1, 6, 100];
/** A terminal's colour and cursor sequences, then every other control character but the tab and the line feed. */
// eslint-disable-next-line no-control-regex
const CONTROLS = /\x1b\[[0-?]*[ -/]*[@-~]|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;
/** The one field set every review read asks for (A2), whoever the caller. */
const FIELDS = 'number,state,baseRefName,headRefName,headRefOid,body,isCrossRepository';
const STATES = { OPEN: 'open', MERGED: 'merged', CLOSED: 'closed' };
/** A comment's url as GitHub gives it: the repository and the comment's own id. */
const COMMENT_URL = /^https:\/\/[^/\s]+\/([\w.-]+)\/([\w.-]+)\/pull\/\d+#issuecomment-(\d+)$/;

/** The lines round each failure `lines` name, the last ones: another suite's green output can push them far from a log's end. */
function failuresIn(lines) {
  let until = -1;
  return lines.filter((line, at) => {
    if (FAILURE.test(line)) until = at + LINES_AFTER;
    return at <= until || FAILURE.test(lines[at + LINES_BEFORE] ?? '');
  }).slice(-FAILURE_LINES);
}

/** A `gh` PR as a **Review**; a state off the three throws rather than being guessed at. */
function reviewOf(pr) {
  const state = STATES[pr?.state];
  if (state === undefined) throw new Error(`gh: a PR in state ${JSON.stringify(pr?.state)}`);
  return {
    number: pr.number, state, base: pr.baseRefName, head: pr.headRefName, headSha: pr.headRefOid,
    body: pr.body, crossRepo: pr.isCrossRepository,
  };
}

function json(said, what) {
  try {
    return JSON.parse(said);
  } catch {
    throw new Error(`gh ${what}: an answer that is not JSON`);
  }
}

/** A Gate workflow job's check run, one per matrix OS (`.github/workflows/gate.yml`). */
const GATE_JOB = /^gate \([^()]+\)$/;

const FAILED = new Set(['failure', 'cancelled', 'timed_out', 'action_required', 'stale']);
const PASSED = new Set(['success', 'neutral', 'skipped']);

/** What Actions notes on a job it stopped at its `timeout-minutes`, and how much of the note is kept. */
const OUT_OF_TIME = /has exceeded the maximum execution time/;
const NOTE_CHARS = 200;

/** An Actions run's page as a check run links it, and a check run's own address: each names its repository. */
const RUN_URL = /^https:\/\/[^/\s]+\/([\w.-]+\/[\w.-]+)\/actions\/runs\/(\d+)(?:\/|$)/;
const CHECK_RUN_URL = /\/repos\/([\w.-]+\/[\w.-]+)\/check-runs\/\d+$/;

/** The id of the Actions run of this repository that a check run is a job of, or undefined. */
function runIdOf(run) {
  const [, repo, id] = RUN_URL.exec(run.details_url) ?? [];
  if (id === undefined || run.app?.slug !== 'github-actions' || CHECK_RUN_URL.exec(run.url)?.[1] !== repo) return undefined;
  return Number(id);
}

/**
 * A check run as a **Check** (ci-gate L3): not completed is pending; a conclusion off both lists throws, never guessed.
 * A failed one names its Actions run where it has one, for `rerunFailed` and `failedLog`; `cancelled` marks one that
 * was called off, as a second run of the same commit is, and so judged nothing. GitHub says `cancelled` of a job that
 * ran out of time too, which is a break: only an annotation (`notesOn`) tells the two apart. It is kept as `timedOut`,
 * one line safe to print, since `failedLog` has nothing of such a job.
 */
function checkOf(run, notesOn) {
  if (typeof run?.name !== 'string') throw new Error('gh api check-runs: a run with no name');
  const outcome = run.status !== 'completed' ? 'pending' : FAILED.has(run.conclusion) ? 'fail' : PASSED.has(run.conclusion) ? 'pass' : null;
  if (outcome === null) throw new Error(`gh api check-runs: ${run.name} concluded ${JSON.stringify(run.conclusion)}`);
  const runId = outcome === 'fail' ? runIdOf(run) : undefined;
  const row = { name: run.name, outcome, ...(runId === undefined ? {} : { runId }), ...(run.conclusion === 'skipped' ? { skipped: true } : {}) };
  if (run.conclusion !== 'cancelled') return row;
  const late = runId === undefined ? undefined : notesOn(run).find((note) => OUT_OF_TIME.test(note?.message));
  return late === undefined ? { ...row, cancelled: true } : { ...row, timedOut: oneLine(late.message.replace(CONTROLS, ''), NOTE_CHARS) };
}

/** A review's number, or a run's id, as its argv word; anything but a positive integer throws, so no flag rides in its slot. */
function numbered(n, what = 'PR number') {
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(`gh: ${JSON.stringify(n)} is not a ${what}`);
  return String(n);
}

/** Calls `use(file)` with `body` in a temporary file, so a long body never rides on the command line; `files` lie beside it, where its `./<name>` finds them. */
function withBodyFile(body, use, files = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-pr-'));
  try {
    const file = path.join(dir, 'body.md');
    fs.writeFileSync(file, body, { mode: 0o600 });
    for (const { name, bytes } of files) fs.writeFileSync(path.join(dir, name), bytes, { mode: 0o600 });
    return use(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * **Host** over `run(args) -> stdout` (`ghRun(cwd)` in use, a fake in tests). A `label` is created first and
 * dropped from the write when `gh` cannot make it: a label never costs the PR.
 * @param {(args: string[], opts?: {timeout?: number}) => string} run
 * @returns {import('./host.mjs').Host}
 */
export function githubHost(run) {
  /** The latest check runs on one full sha, one page; runs past it throw rather than read as fewer. */
  const latestRuns = (sha) => {
    if (typeof sha !== 'string' || !FULL_SHA.test(sha)) throw new Error(`gh: ${JSON.stringify(sha)} is not a full commit sha`);
    // A hung `gh` expires into a throw, which `checksAt` reads as `unread`; only the CI reads carry a timeout.
    const said = json(run(['api', `repos/{owner}/{repo}/commits/${sha}/check-runs?filter=latest&per_page=100`], { timeout: CHECKS_TIMEOUT_MS }), 'api check-runs');
    if (!Array.isArray(said?.check_runs) || !Number.isSafeInteger(said.total_count)) throw new Error('gh api check-runs: an answer that is not the shape');
    if (said.total_count > said.check_runs.length) throw new Error(`gh api check-runs: ${said.total_count} runs, more than one page`);
    return said.check_runs;
  };
  const notesOn = (check) => {
    if (!Number.isSafeInteger(check.id) || check.id < 1) throw new Error(`gh api check-runs: ${check.name} has no id`);
    const notes = json(run(['api', `repos/{owner}/{repo}/check-runs/${check.id}/annotations?per_page=100`], { timeout: CHECKS_TIMEOUT_MS }), 'api annotations');
    if (!Array.isArray(notes)) throw new Error('gh api annotations: an answer that is not a list');
    return notes;
  };
  // `flags` are the write's label flags, `why` the first line of the refusal that dropped them (else absent).
  const labelled = (label, flag) => {
    if (label === undefined) return { flags: [] };
    try {
      run(['label', 'create', label, '--force']);
      return { flags: [flag, label] };
    } catch (err) {
      // `gh` says why on stderr; the error's own first line is only the command that failed.
      return { flags: [], why: String(err?.stderr?.trim() || (err?.message ?? err)).split('\n')[0] || 'label refused' };
    }
  };
  const withBody = (args, body) => (body === undefined ? run(args) : withBodyFile(body, (file) => run([...args, '--body-file', file])));
  const upload = (args, body, files) => withBodyFile(body, (file) => {
    const attached = files.flatMap(({ name }) => ['--attach', path.join(path.dirname(file), name)]);
    try {
      run([...args, '--body-file', file, ...attached], { timeout: UPLOAD_TIMEOUT_MS });
    } catch (err) {
      const said = String(err?.stderr ?? '').trim() || err.message;
      if (/unknown flag: --attach/.test(said)) throw new Error('this gh cannot upload pictures; update gh');
      // gh names a file by its whole path; the folder is new each time, so the same failure would never read the same.
      throw new Error(said.replaceAll(path.dirname(file) + path.sep, ''));
    }
  }, files);
  const comments = (n) => {
    const said = json(run(['pr', 'view', numbered(n), '--json', 'comments']), 'pr view').comments;
    if (!Array.isArray(said)) throw new Error('gh pr view: no comments list');
    return said;
  };
  return {
    cli: 'gh',
    reviews({ head, base, state, mine = false, limit = 100 }) {
      const args = ['pr', 'list', ...(head === undefined ? [] : ['--head', head]), ...(base === undefined ? [] : ['--base', base]), '--state', state];
      const said = json(run([...args, ...(mine ? ['--author', '@me'] : []), '--json', FIELDS, '--limit', String(limit)]), 'pr list');
      if (!Array.isArray(said)) throw new Error('gh pr list: an answer that is not a list');
      return said.map(reviewOf);
    },
    review: (n) => reviewOf(json(run(['pr', 'view', numbered(n), '--json', FIELDS]), 'pr view')),
    open({ base, head, title, body, draft = false, label }) {
      const { flags, why } = labelled(label, '--label');
      const args = ['pr', 'create', ...(draft ? ['--draft'] : []), '--base', base, '--head', head, '--title', title, ...flags];
      const number = Number(/\/pull\/(\d+)\s*$/.exec(String(withBody(args, body)).trim())?.[1]);
      if (!Number.isSafeInteger(number) || number < 1) throw new Error('gh pr create: no PR url in its answer');
      return why === undefined ? { number } : { number, why };
    },
    edit(n, { base, title, body, label, files = [] } = {}) {
      const { flags: labels, why } = labelled(label, '--add-label');
      const flags = [...(base === undefined ? [] : ['--base', base]), ...(title === undefined ? [] : ['--title', title]), ...labels];
      const args = ['pr', 'edit', numbered(n), ...flags];
      if (files.length === 0) withBody(args, body);
      else upload(args, body, files);
      return why === undefined ? {} : { why };
    },
    comment(n, body) {
      withBody(['pr', 'comment', numbered(n)], body);
    },
    /** One comment of this account per `marker` on review `n`: posted, edited in place, or left. Answers which. */
    upsertComment(n, marker, body) {
      const text = `${marker}\n${body}`;
      const mine = comments(n).find((each) => each?.viewerDidAuthor === true && typeof each.body === 'string' && each.body.startsWith(marker));
      if (!mine) {
        withBody(['pr', 'comment', numbered(n)], text);
        return 'posted';
      }
      // GitHub hands a comment back with CRLF line ends: the same text all the same.
      if (mine.body.replace(/\r\n/g, '\n').trimEnd() === text.replace(/\r\n/g, '\n').trimEnd()) return 'none';
      const [, owner, repo, id] = COMMENT_URL.exec(String(mine.url ?? '')) ?? [];
      if (id === undefined) throw new Error('gh pr view: the comment has no comment url');
      // `-f`, a raw string: the allowlist refuses `--input` and `-F`, whose `@file` reads a local file into the request.
      run(['api', `repos/${owner}/${repo}/issues/comments/${id}`, '--method', 'PATCH', '-f', `body=${text}`]);
      return 'edited';
    },
    /** The latest check runs on one full sha; runs past the one page throw rather than read as fewer. */
    checks(sha) {
      return latestRuns(sha).map((check) => checkOf(check, notesOn));
    },
    /**
     * One row per latest `gate (<os>)` run on `sha`, its tree from its `tested-tree` annotation (cheap-suite L7):
     * null when it names none, or more than one, so a second notice a test prints never picks the tree.
     */
    testedTrees(sha) {
      // Actions' own runs only: another app with checks:write could post a `gate (...)` run of its own.
      return latestRuns(sha).filter((check) => GATE_JOB.test(check?.name) && check.app?.slug === 'github-actions').map((check) => {
        const notes = notesOn(check);
        const trees = new Set(notes.filter((note) => note?.title === 'tested-tree').map((note) => String(note.message).trim()));
        // A full page may have pushed the real notice off it, leaving a forged one alone: no proof.
        return { name: check.name, conclusion: String(check.conclusion ?? check.status), tree: trees.size === 1 && notes.length < 100 ? [...trees][0] : null };
      });
    },
    /** Run the failed jobs of one Actions run again. */
    rerunFailed(runId) {
      run(['run', 'rerun', numbered(runId, 'run id'), '--failed'], { timeout: CHECKS_TIMEOUT_MS });
    },
    /** The last lines of what a run's failed jobs printed, then the failures named before those, safe to print. Last, since a reader cuts the start. */
    failedLog(runId) {
      const said = run(['run', 'view', numbered(runId, 'run id'), '--log-failed'], LOG_READ);
      const lines = said.replace(CONTROLS, '').trimEnd().split('\n');
      const earlier = failuresIn(lines.slice(0, -LOG_LINES));
      return [...lines.slice(-LOG_LINES), ...(earlier.length > 0 ? ['Failures named earlier in the log:', ...earlier] : [])].join('\n');
    },
    signedIn() {
      try {
        run(['api', 'user', '--jq', '.login']);
        return true;
      } catch {
        return false;
      }
    },
    /** The signed-in account's login as `gh` answers it, or null when signed out or it answers none. */
    login() {
      let said;
      try {
        said = run(['api', 'user', '--jq', '.login']);
      } catch {
        return null;
      }
      return String(said).trim() || null;
    },
  };
}
