/**
 * `pilot test [--as <role>] [--scope slice] [--since <ref>]`, the one way an agent runs the tests
 * (tested-once spec 4; L5, A2, A6): `testsFor` says whether they run, in one line with the reason;
 * a run is the repository's own command (`repo-tools.mjs`) through `runTests`, which writes its ledger row.
 * `--scope slice` sets `PILOT_TEST_SCOPE=slice` for the run. Exit 0 green, the run's status red, 2 usage.
 */

import { execFileSync, spawnSync } from 'node:child_process';

import { hostFor } from '../deck/host.mjs';
import { provenTree } from './checks.mjs';
import { runTests } from './integrate.mjs';
import { toolsIn } from './repo-tools.mjs';
import { sendFact } from './send-fact.mjs';
import { failingPart } from './test-failures.mjs';
import { headOf, ledgerHome, slugOf, testsFor, worktreeTree } from './test-ledger.mjs';

/** QA reuses CI's proof of the tip (L6, A3); false makes QA ledger-only. */
export const CI_REUSE = true;

const USAGE = 'usage: pilot test [--as <role>] [--scope slice] [--since <ref>]';
const ROLE = /^[a-z][a-z-]*$/;

/** `{ as, scope, since }` from argv, or `{ error }`. */
function parse(argv) {
  const opts = { as: 'cli', scope: null, since: null };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!['--as', '--scope', '--since'].includes(flag) || value === undefined) return { error: USAGE };
    i += 1;
    if (flag === '--as' && !ROLE.test(value)) return { error: `--as takes a role name, not ${JSON.stringify(value)}` };
    if (flag === '--scope' && value !== 'slice') return { error: `--scope takes slice, not ${JSON.stringify(value)}` };
    opts[flag.slice(2)] = value;
  }
  return opts;
}

/** `ref` as a full commit sha in `cwd`, or null when it names none. */
function commitOf(cwd, ref) {
  const out = spawnSync('git', ['rev-parse', '-q', '--verify', '--end-of-options', `${ref}^{commit}`], { cwd, encoding: 'utf8', windowsHide: true });
  return out.status === 0 ? out.stdout.trim() : null;
}

/** `provenTree` on `cwd`'s HEAD since `base`, `host` resolved from `cwd` when not given; a throw is no proof. */
function ciProof(cwd, host, base) {
  const head = commitOf(cwd, 'HEAD');
  if (head === null) return { tree: null, line: 'no ci proof: no HEAD' };
  const git = (args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  try {
    return provenTree({ host: host === undefined ? hostFor(cwd) : host, git, sha: head, base });
  } catch (err) {
    return { tree: null, line: `no ci proof: ${String(err?.message ?? err).split(/\r?\n/)[0]}` };
  }
}

// `home` reaches `runTests` as given: inside the suite an unpassed one reads and writes no row (L8).
// `--as qa --since <ref>` with no run that speaks for this code asks CI's proof of HEAD (spec 2, L6): the same code
// starts no process; other code runs the selection since the proved tree.
export function testCli(argv, { cwd = process.cwd(), home, host, print = console.log } = {}) {
  const opts = parse(argv);
  if (opts.error) {
    print(opts.error);
    return 2;
  }
  let since;
  if (opts.since !== null) {
    since = commitOf(cwd, opts.since);
    if (since === null) {
      print(`--since names no commit: ${opts.since}`);
      return 2;
    }
  }
  let chosen = toolsIn(cwd).test({ since });
  if (chosen.missing) {
    print(chosen.missing);
    return 2;
  }
  const tree = worktreeTree(cwd);
  const asked = testsFor({
    cwd, tree, since: since ?? null, home: ledgerHome(home), scope: opts.scope, command: chosen.command, full: chosen.full, slug: slugOf(headOf(cwd).branch),
    ...(CI_REUSE && opts.as === 'qa' && since !== undefined && { proof: () => ciProof(cwd, host, since) }),
  });
  print(asked.line);
  if (asked.reused) return 0;
  if (asked.since !== null && asked.since !== since) {
    since = asked.since;
    chosen = toolsIn(cwd).test({ since });
  }
  const saved = process.env.PILOT_TEST_SCOPE;
  if (opts.scope === 'slice') process.env.PILOT_TEST_SCOPE = 'slice';
  let run;
  try {
    run = runTests(cwd, chosen.command, {
      full: chosen.full, label: `test-${opts.as}`, where: opts.as, since: chosen.selected ? since : null, home, tree, slot: !chosen.selected,
    });
  } finally {
    if (saved === undefined) delete process.env.PILOT_TEST_SCOPE;
    else process.env.PILOT_TEST_SCOPE = saved;
  }
  const counts = run.counts ?? `exit ${run.status}`;
  const scope = run.scope ? `; ${run.scope}` : '';
  // The deck reads the run from the ledger; nobody has to report it (run-facts S3).
  const { branch } = headOf(cwd);
  if (branch) void sendFact({ cwd, kind: 'tested', branch });
  if (run.status === 0) {
    print(`tests green: ${counts}${scope}; ${run.minutes} min`);
    return 0;
  }
  print(`tests red: ${counts}${failingPart(run.failures)}; ${run.minutes} min; log ${run.log}`);
  return typeof run.status === 'number' ? run.status : 1;
}

export const main = (argv) => testCli(argv);
