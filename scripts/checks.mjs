/**
 * The **Checks** seam (ci-gate spec 7, 9, 10; L1-L4, A2): one commit's host checks read as one **Verdict**, the gate
 * land and a gate2 pass on it, and the **Check line** every step prints. Host and git are injected; nothing here
 * starts a process of its own. A host that cannot answer is **Unread**, never green.
 *
 * @typedef {{ state: 'green'|'red'|'pending'|'none'|'unread', sha: string, failed: string[], pending: string[],
 *   skipped: string[], cancelled: string[], why?: string, leg?: string }} Verdict
 */

import { FULL_SHA } from '../deck/host-github.mjs';
import { outrunsProof } from './select-tests.mjs';

const OUTCOMES = new Set(['pass', 'fail', 'pending']);
/** A workflow file GitHub runs (top level of `.github/workflows`) or GitLab's one file. */
const CI_FILE = /^(?:\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.yml)$/;
const LINE = /^checks (green|red|pending|none|unread) at ([0-9a-f]{7})(?:: (\S.*))?$/;
/** A **leg**: the `<os>` of one `gate (<os>)` job, as GitHub's runner labels spell it (`ubuntu-latest`). */
export const LEG = /^[a-z0-9][a-z0-9.-]{0,39}$/;
/** A gate job's check: the bare `gate` of a gate skipped whole, or one leg's `gate (<os>)`. */
const GATE_JOB = /^gate(?: \(.*\))?$/;

/** `sha`, or a throw when it is not a full commit sha, before any host or git call (spec 10). */
function fullSha(sha) {
  if (typeof sha !== 'string' || !FULL_SHA.test(sha)) throw new TypeError(`checks: ${JSON.stringify(sha)} is not a full commit sha`);
  return sha;
}

/** The first line a failure says: the CLI's stderr before the error's own message, which only names the command. */
const firstLine = (err) => String(err?.stderr?.trim() || (err?.message ?? err)).split(/\r?\n/)[0] || 'no answer';

/**
 * The **Verdict** on `sha` (L3; honest-checks L1): red if any check failed, else pending if any is, else none if one was
 * called off or none passed, else green. A check called off or skipped judged nothing: it is in `cancelled` or `skipped`,
 * and in neither where its name passed in another run. With a
 * `leg`, only the check named `gate (<leg>)` counts (or, with none, the bare `gate` of a gate skipped whole) and the
 * verdict carries the leg, so its line marks itself; where checks ran but no gate job of any leg did, the whole verdict
 * answers without the leg. The leg is matched here, after the read: it never reaches the host.
 */
export function checksAt({ host, sha, leg: asked }) {
  fullSha(sha);
  if (asked !== undefined && (typeof asked !== 'string' || !LEG.test(asked))) throw new TypeError(`checks: ${JSON.stringify(asked)} is not a leg`);
  let leg = asked;
  const verdict = (state, { failed = [], pending = [], skipped = [], cancelled = [], why } = {}) => ({
    state, sha, failed, pending, skipped, cancelled, ...(why === undefined ? {} : { why }), ...(leg === undefined ? {} : { leg }),
  });
  if (host === null) return verdict('none', { why: 'no host' });
  let checks;
  try {
    checks = host.checks(sha);
    if (!Array.isArray(checks) || !checks.every((check) => typeof check?.name === 'string' && OUTCOMES.has(check.outcome))) {
      throw new Error('checks: an answer that is not the shape');
    }
  } catch (err) {
    return verdict('unread', { why: firstLine(err) });
  }
  if (leg !== undefined && checks.length > 0 && !checks.some((check) => GATE_JOB.test(check.name))) {
    // No gate job of any leg (gate-tooling L6, A4): a self-hosted repository's own jobs; the whole verdict answers, plain.
    leg = undefined;
  } else if (leg !== undefined) {
    const legChecks = checks.filter((check) => check.name === `gate (${leg})`);
    // No such leg, but the whole `gate` job ran as one check (skipped by gate.yml's `if`): that check is the answer.
    checks = legChecks.length > 0 ? legChecks : checks.filter((check) => check.name === 'gate');
  }
  const named = (is) => checks.filter(is).map((check) => check.name);
  const passed = new Set(named((check) => check.outcome === 'pass' && !check.skipped));
  const unjudged = (is) => [...new Set(named(is))].filter((name) => !passed.has(name));
  const found = {
    failed: named((check) => check.outcome === 'fail' && !check.cancelled),
    pending: named((check) => check.outcome === 'pending'),
    skipped: unjudged((check) => check.skipped),
    cancelled: unjudged((check) => check.cancelled),
  };
  if (found.failed.length > 0) return verdict('red', found);
  if (found.pending.length > 0) return verdict('pending', found);
  return verdict(passed.size > 0 && found.cancelled.length === 0 ? 'green' : 'none', found);
}

/** True of a none on a commit no check has reached: one that names a job skipped or called off is an answer. */
export const isUnreached = ({ state, skipped, cancelled }) => state === 'none' && skipped.length + cancelled.length === 0;

/** True when the tree at `sha` holds a workflow file or `.gitlab-ci.yml` (**CI configured**). `git` is argv only. */
export function ciConfigured(git, sha) {
  // `-z`: a name git would quote (non-ASCII bytes) is printed raw, so it is never missed; `--full-tree`: from any folder.
  const files = git(['ls-tree', '--full-tree', '-r', '-z', '--name-only', fullSha(sha), '--', '.github/workflows', '.gitlab-ci.yml']);
  return files.split('\0').some((file) => CI_FILE.test(file));
}

/** True on green, or on none with no host (A2): the pass rule land and a gate2 share before the CI-configured read. */
export const passes = ({ state, why }) => state === 'green' || (state === 'none' && why === 'no host');

/**
 * The land gate (L4, A2): ok on green, and on none only with no host or where CI is not configured and no job was
 * skipped or called off, noted in the line. An unreadable tree counts as configured, so the gate stays shut.
 */
export function checksGate({ host, git, sha }) {
  const verdict = checksAt({ host, sha });
  const pass = (said) => ({ ok: true, line: checkLine(said) });
  if (passes(verdict)) return pass(verdict);
  if (isUnreached(verdict)) {
    let configured = true;
    try {
      configured = ciConfigured(git, sha);
    } catch {
      // Unreadable: configured stays true, and the refusal below is the answer.
    }
    if (!configured) return pass({ ...verdict, why: 'no CI configured' });
  }
  return { ok: false, line: checkLine(verdict) };
}

/** A run's slug as `feat/<slug>` names it: one path segment, so the run record's path is fixed (land-again-kept L2). */
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** How many first-parent ancestors `checkedTip` reads for a checked commit before it refuses. */
const WALK = 20;

/**
 * True when the trees of `from` and `to`, each a commit or a tree, differ by this run's record alone: the diff, renames
 * off, names exactly `docs/design/<slug>/run.json`, a regular 100644 blob at `to`. Anything git cannot answer is false.
 */
export function recordAlone(git, from, to, slug) {
  if (typeof slug !== 'string' || !SLUG.test(slug) || slug.includes('..')) return false;
  const record = `docs/design/${slug}/run.json`;
  try {
    fullSha(from);
    fullSha(to);
    // `-z`: a name git would quote is printed raw; `--no-renames`: a file moved into the record still names its old path;
    // `--ignore-submodules=none`: a `diff.ignoreSubmodules` setting cannot hide a gitlink changed at another path;
    // `--name-status`: land's `git` trims its answer, and the status before it keeps a path's own leading space;
    // `--no-relative` and `--full-tree`: from a subdirectory, `diff.relative` cannot hide a path outside it.
    const changed = git(['diff', '--no-relative', '--no-renames', '--ignore-submodules=none', '--name-status', '-z', from, to, '--']).split('\0').filter(Boolean);
    if (changed.length !== 2 || changed[1] !== record) return false;
    const entry = git(['ls-tree', '--full-tree', '-z', to, '--', record]).split('\0').filter(Boolean);
    return entry.length === 1 && /^100644 blob [0-9a-f]{40,64}\t/.test(entry[0]) && entry[0].endsWith(`\t${record}`);
  } catch {
    return false;
  }
}

/**
 * True when `to` is **Record-only** past `from` (land-again-kept L2): `from` is an ancestor of `to`, and their trees
 * differ by this run's record alone (`recordAlone`). A tree diff, never authorship. Anything git cannot answer is false.
 */
export function runRecordOnly(git, from, to, slug) {
  fullSha(from);
  fullSha(to);
  try {
    git(['merge-base', '--is-ancestor', from, to]);
  } catch {
    return false;
  }
  return recordAlone(git, from, to, slug);
}

/**
 * True when every check still pending at `sha` is a repeat: by its name it passed at `at`, and was not skipped there
 * (landing-fixes spec 14). A check `at` lacks was never finished there. Anything the host cannot answer is false.
 */
function onlyRepeats(host, sha, at) {
  const { state, pending } = checksAt({ host, sha });
  if (state !== 'pending') return false;
  try {
    const before = host.checks(at);
    return pending.every((name) => {
      const same = before.filter((check) => check.name === name);
      return same.length > 0 && same.every((check) => check.outcome === 'pass' && check.skipped !== true);
    });
  } catch {
    return false;
  }
}

/**
 * The commit whose checks a landing of `sha` stands on (land-again-kept L3): `sha` itself by `checksGate`, and only
 * when `sha` reads none with CI configured, or pending (landing-fixes spec 14), its nearest first-parent ancestor C
 * with any checks, within `WALK`, if `sha` is record-only past C and C passes `checksGate`. For a pending `sha`, C must
 * also have finished every check `sha` still waits for (`onlyRepeats`); else `sha` refuses with its own pending line.
 * Red or unread at `sha` refuse as `checksGate` does.
 */
export function checkedTip({ host, git, sha, slug }) {
  const gate = checksGate({ host, git, sha });
  const refused = { ok: false, sha, line: gate.line };
  if (gate.ok) return { ok: true, sha, line: gate.line };
  const state = parseCheckLine(gate.line)?.state;
  if (state !== 'none' && state !== 'pending') return refused;
  let ancestors;
  try {
    ancestors = git(['rev-list', '--first-parent', `--max-count=${WALK + 1}`, sha]).split(/\r?\n/).filter(Boolean);
  } catch {
    return refused;
  }
  if (ancestors[0] !== sha) return refused;
  for (const at of ancestors.slice(1)) {
    if (!FULL_SHA.test(at)) return refused;
    if (isUnreached(checksAt({ host, sha: at }))) continue;
    if (!runRecordOnly(git, at, sha, slug)) return refused;
    const there = checksGate({ host, git, sha: at });
    const line = `${there.line} (run record to ${sha.slice(0, 7)})`;
    if (state === 'pending' && !(there.ok && onlyRepeats(host, sha, at))) return refused;
    return there.ok ? { ok: true, sha: at, line } : { ok: false, sha, line };
  }
  return refused;
}

/** At least this many Gate jobs, one per OS, before a run proves anything (cheap-suite A2). */
const PROOF_JOBS = 3;

/**
 * The **Proof** a green CI run gives a landing (cheap-suite spec 5; L7, A2): the tree at least three `gate (<os>)`
 * jobs, each a different one, whose check runs sit on the exact tip `sha`, all passed and all named; or null with the
 * line saying why not. The tree is what the jobs checked out, a PR run's merge commit (F9), not `sha^{tree}`: the
 * caller diffs it against the tree it lands and tests the difference. `base...sha` touching `.github/` or a
 * `FULL_TRIGGERS` file is never proved, since the run it would trust is the one it changed.
 */
export function provenTree({ host, git, sha, base }) {
  fullSha(sha);
  fullSha(base);
  const none = (why) => ({ tree: null, line: `no ci proof: ${why}` });
  if (host === null) return none('no host');
  let changed;
  try {
    // `-z`: a name git would quote is printed raw; `--no-renames`: a file moved out of `.github/` still names it;
    // `--no-relative`: `diff.relative` cannot hide a path outside the folder land runs in.
    changed = git(['diff', '--no-relative', '--name-only', '--no-renames', '-z', `${base}...${sha}`, '--']).split('\0').filter(Boolean);
  } catch (err) {
    return none(`the feature diff is unreadable: ${firstLine(err)}`);
  }
  const trigger = changed.find(outrunsProof);
  if (trigger !== undefined) return none(`${trigger} changed`);
  let rows;
  try {
    rows = host.testedTrees(sha);
    if (!Array.isArray(rows) || !rows.every((row) => typeof row?.name === 'string')) throw new Error('testedTrees: an answer that is not the shape');
  } catch (err) {
    return none(firstLine(err));
  }
  const jobs = new Set(rows.map((row) => row.name)).size;
  if (jobs < PROOF_JOBS) return none(`${jobs} gate jobs, fewer than ${PROOF_JOBS}`);
  const failed = rows.find((row) => row.conclusion !== 'success');
  if (failed !== undefined) return none(`${failed.name} concluded ${failed.conclusion}`);
  const blank = rows.find((row) => typeof row.tree !== 'string' || !FULL_SHA.test(row.tree));
  if (blank !== undefined) return none(`${blank.name} named no tree`);
  const tree = rows[0].tree;
  if (rows.some((row) => row.tree !== tree)) return none('the gate jobs tested different trees');
  return { tree, line: `ci proved ${tree.slice(0, 7)} on ${rows.length} jobs` };
}

/**
 * The most characters of a **Check line**: what a gate2's `checks` field takes. Its own number, not that field's
 * import: this file judges a self-right's fix, so it imports nothing such a fix may edit.
 */
const LINE_MAX = 600;

/** What would break a **Check line** in two: a job's name is its workflow's to choose, and the deck reads a landing by its lines. */
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]+/gu;

/** `groups`, each `[label, names]`, as one text on one line of at most `room` characters, the names past it counted. */
function namesIn(groups, room) {
  const pieces = groups.filter(([, names]) => names.length > 0)
    .flatMap(([label, names], group) => names.map((name, at) => (at > 0 ? `, ${name}` : `${group > 0 ? '; ' : ''}${label}${name}`).replace(BREAKS, ' ')));
  if (pieces.join('').length <= room) return pieces.join('');
  const spare = `, and ${pieces.length} more`.length;
  let shown = '';
  let at = 0;
  while (shown.length + pieces[at].length + spare <= room) shown += pieces[at++];
  return `${shown}${at > 0 ? ', ' : ''}and ${pieces.length - at} more`;
}

/**
 * The **Check line**: `checks <state> at <sha7>[: <names>]`, the failed or pending names, else the why, else the names a
 * none or a green has of jobs called off and skipped; at most `LINE_MAX` characters. A verdict read
 * with a leg prints the **leg line**, ` on <leg>` after the sha7, which `parseCheckLine` refuses (L2).
 */
export function checkLine({ state, sha, failed = [], pending = [], skipped = [], cancelled = [], why, leg }) {
  const head = `checks ${state} at ${sha.slice(0, 7)}${leg === undefined ? '' : ` on ${leg}`}`;
  if (why !== undefined) return `${head}: ${why}`.slice(0, LINE_MAX);
  const groups = state === 'red' ? [['', failed]] : state === 'pending' ? [['', pending]] : [['cancelled: ', cancelled], ['skipped: ', skipped]];
  const names = namesIn(groups, LINE_MAX - head.length - 2);
  return names === '' ? head : `${head}: ${names}`;
}

/** A **Check line** read back, or null when `line` is not one. A name holding `, ` reads back as two. */
export function parseCheckLine(line) {
  const [, state, sha7, names] = LINE.exec(String(line)) ?? [];
  return state === undefined ? null : { state, sha7, names: names === undefined ? [] : names.split(', ') };
}
