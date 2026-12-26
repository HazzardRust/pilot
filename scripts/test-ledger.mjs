/**
 * The test ledger (tested-once spec 4; ADR 0229 L3, L4, L8): one jsonl line per test run, appended by
 * `runTests` after the process exits, its `exit` that process's own status. `testsFor`
 * reads them back for every caller that may run the tests. A worktree's tree takes each
 * `docs/design/<slug>/run.json` from HEAD, since the deck rewrites it while a run is in flight. Any process of the user can append here, so agents never write it (L4).
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { privateDir } from '../hooks/lib/atomic-write.js';
import { hostPlatform } from '../hooks/lib/platform.js';
import { recordAlone } from './checks.mjs';
import { MERGE_DEFERRED } from './select-tests.mjs';

export const RECORDS = [':(glob)docs/design/*/run.json', ':(glob)docs/design/*/principles.md'];

/** The ledger file under `home`. */
const ledgerPath = (home) => path.join(home, '.claude', 'pilot', 'tests', 'ledger.jsonl');

/** This process's node major, the `node` of every row it writes and reads. */
const nodeMajor = () => Number(process.versions.node.split('.')[0]);

/** The home whose ledger a run reads and writes: `home` as passed; else none inside the suite (`PILOT_GATE_HOME_STORE` set; L8), the user's own outside it. */
export const ledgerHome = (home) => home ?? (process.env.PILOT_GATE_HOME_STORE ? null : os.homedir());

const gitIn = (cwd, args, env = process.env) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

/** `{ sha, branch }` of `cwd`'s HEAD, each null where git names none (no repository, unborn, detached). */
export function headOf(cwd) {
  const out = (args) => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  // One git for a born HEAD; an unborn one (or none) fails it, and only then is the branch asked for.
  const both = out(['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']);
  if (both.status === 0) {
    const [sha, ref] = both.stdout.trim().split('\n');
    return { sha, branch: ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : null };
  }
  return { sha: null, branch: out(['branch', '--show-current']).stdout?.trim() || null };
}

/**
 * The tree sha of `cwd`'s worktree, untracked files included and run records from HEAD, written
 * through a copy of the index so the real one is untouched; null when `cwd` is not in a git work
 * tree. Any other git failure throws.
 */
export function worktreeTree(cwd) {
  const where = spawnSync('git', ['rev-parse', '--is-inside-work-tree', '--show-toplevel', '--git-path', 'index'], { cwd, encoding: 'utf8', windowsHide: true });
  const [inside, top, gitIndex] = (where.stdout ?? '').trim().split('\n');
  if (where.status !== 0 || inside !== 'true') return null;
  const index = path.resolve(cwd, gitIndex);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-tree-'));
  try {
    const copy = path.join(scratch, 'index');
    if (fs.existsSync(index)) {
      fs.copyFileSync(index, copy);
      // The copy is given the index's mtime (Linux stamps a fresh one), which git's racy-git rule
      // reads: an entry no older than it is hashed again, so a same-size edit in that second is seen.
      const { atime, mtime } = fs.statSync(index);
      fs.utimesSync(copy, atime, mtime);
    }
    const env = { ...process.env, GIT_INDEX_FILE: copy };
    gitIn(top, ['add', '-A', '--', '.', ...RECORDS.map((spec) => spec.replace(':(glob)', ':(exclude,glob)'))], env);
    gitIn(top, ['reset', '-q', 'HEAD', '--', ...RECORDS], env);
    return gitIn(top, ['write-tree'], env);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/** The feature slug a branch belongs to: `feat/<slug>`, `slice/<slug>-s<n>`, `fix/<slug>-s<n>`, `qa/<slug>`; else null. */
export function slugOf(branch) {
  const match = /^(feat|slice|fix|qa)\/(.+)$/.exec(String(branch ?? ''));
  if (!match) return null;
  return match[1] === 'slice' || match[1] === 'fix' ? match[2].replace(/-s\d+\w*$/, '') : match[2];
}

/**
 * Appends `row` as one line to the ledger under `home` (0600 on create), stamped by this process over
 * whatever `row` carries: `at` now, `slug` from its branch, and the `platform` and `node` `testsFor`
 * matches, so a row's identity is its writer's, never its caller's.
 */
export function recordRun(row, { home }) {
  const file = ledgerPath(home);
  privateDir(path.dirname(file));
  const stamped = { ...row, at: new Date().toISOString(), slug: slugOf(row.branch), platform: hostPlatform(), node: nodeMajor() };
  fs.appendFileSync(file, `${JSON.stringify(stamped)}\n`, { mode: 0o600 });
}

/** Every well-formed row of the ledger under `home`, oldest first; an unreadable line is skipped. */
function rowsIn(home) {
  let text;
  try {
    text = fs.readFileSync(ledgerPath(home), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  return text.split('\n').flatMap((line) => {
    try {
      const row = JSON.parse(line);
      return row && typeof row === 'object' ? [row] : [];
    } catch {
      return []; // A blank, torn or foreign line proves nothing; the rows around it still stand.
    }
  });
}

/** A scope line that defers part of the run to a later step: the row is not complete. */
const deferred = (scope) => typeof scope === 'string' && /\bdeferred\b/.test(scope);

/** The one asking scope a deferred row still matches: `integrate` for a merge's narrowed run (merge-rules L7), else `slice`. */
const partialFor = (scope) => (scope.endsWith(`; deferred: ${MERGE_DEFERRED}`) ? 'integrate' : 'slice');

/** Whether the green `row` left out nothing the asking `scope` needs. Cargo runs at CI and at land, so a slice and an integrate do without it. */
const complete = (row, scope) =>
  (!deferred(row.scope) || scope === partialFor(row.scope)) && (scope === 'slice' || row.cargo === null || (scope === 'integrate' && row.cargo === 'skipped'));

/** Whether `row` ran every test: `npm test`, the asked `command` run in full, or a selection that fell back to the full suite. */
const ranFull = (row, command) => (row.since === null ? row.command === 'npm test' || row.command === command : /^full suite: /.test(row.scope ?? ''));

/** The words of a run record are the one thing in it a test reads: the repository's own vocabulary guard, where it has one, on that file. */
function recordPasses(cwd, slug) {
  const top = gitIn(cwd, ['rev-parse', '--show-toplevel']);
  const guard = path.join(top, 'scripts', 'vocabulary.mjs');
  return !fs.existsSync(guard) || spawnSync(process.execPath, [guard, 'check', `docs/design/${slug}/run.json`], { cwd: top, stdio: 'ignore', windowsHide: true }).status === 0;
}

/**
 * The one answer to "do the tests run?" (landing-fixes spec 18): `{ reused, since, line }`, `line` saying which and
 * why, `since` what a run selects since, null for the full suite. The code asked about is `tree`; a run speaks for it
 * when its tree is the same, or differs by the run record of `slug` alone (`recordAlone`) and that record passes
 * `recordPasses`. The newest run that speaks decides: a red one of any size runs the tests, a green one is reused when it
 * was a full run, or ran `command`'s own selection since the same code, with nothing left out that `scope` needs.
 * With no such run, `proof()`, `provenTree`'s answer, stands for a full one; for other code, the tests run since its tree.
 * A row of an injected command, another platform or another node says nothing. With no `slug`, only the exact tree counts.
 */
export function testsFor({ cwd, tree, since = null, command, home, scope = null, slug = null, proof }) {
  const answers = new Map();
  // Each comparison starts git, so each pair is asked once.
  const alike = (from, to) => {
    if (from === to) return 'same code';
    const pair = `${from} ${to}`;
    if (!answers.has(pair)) answers.set(pair, recordAlone((args) => gitIn(cwd, args), from, to, slug) ? 'only the run record changed' : null);
    return answers.get(pair);
  };
  const reuse = (what, how) => (how === 'same code' || recordPasses(cwd, slug)
    ? { reused: true, since, line: `tests reused: ${what} (${how})` }
    : { reused: false, since, line: 'tests run: the run record fails the vocabulary check' });
  const selected = (row) => typeof row.since === 'string' && since !== null &&
    String(row.command).replaceAll(row.since, since) === command && (row.since === since || (row.slug === slug && alike(row.since, since) !== null));
  const rows = typeof tree === 'string' && tree && command && home ? rowsIn(home) : [];
  const named = (row) => `${row.where} ${String(row.sha ?? row.tree).slice(0, 7)}`;
  const reds = [];
  for (const row of rows.reverse()) {
    if (row.since === 'injected' || row.platform !== hostPlatform() || row.node !== nodeMajor()) continue;
    const green = row.exit === 0;
    if (row.tree !== tree && (slug === null || row.slug !== slug)) {
      // A red one from another branch, or none, is compared only once a green one is about to be reused past it.
      if (!green && slug !== null) reds.push(row);
      continue;
    }
    if (green && !(complete(row, scope) && (ranFull(row, command) || selected(row)))) continue;
    const how = alike(row.tree, tree);
    if (how === null) continue;
    const red = green ? reds.find((one) => alike(one.tree, tree) !== null) : row;
    return red ? { reused: false, since, line: `tests run: the last run of this code was red (${named(red)})` } : reuse(named(row), how);
  }
  const proved = proof?.();
  const how = proved?.tree ? alike(proved.tree, tree) : null;
  if (how !== null) return reuse(proved.line, how);
  return { reused: false, since: proved?.tree ?? since, line: `tests run: no green run of this code${proved ? `; ${proved.line}` : ''}` };
}

/** Every row of the feature `slug`, oldest first. */
export function testRunsFor({ slug, home }) {
  return rowsIn(home).filter((row) => row.slug === slug);
}
