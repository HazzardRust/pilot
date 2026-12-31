/**
 * `pilot checks [<ref>] [--wait [<min>]] [--leg <os>]` (ci-gate spec 7; L1, L10): the CI on one commit as S1's
 * **Check line**, its state as the exit code, or a bounded wait while it is pending or not yet registered. The ref is
 * resolved by git to a full sha and only that sha reaches the host, so no ref text is ever a host CLI argument (spec 10).
 * `--leg` reads only the `gate (<os>)` job and prints the **leg line**; the leg is matched in-process, never sent to
 * the host (integrate-linux-leg spec 1, 7).
 */

import { git as gitAt } from './pilot-branch.mjs';
import { hostFor } from '../deck/host.mjs';
import { LEG, checkLine, checksAt, ciConfigured, judgedNothing } from './checks.mjs';
import { holdCrew } from './crew-hold.mjs';
import { sendFact } from './send-fact.mjs';
import { ledgerHome, recordRun, slugOf, testRunsFor } from './test-ledger.mjs';

const USAGE = 'usage: pilot checks [<ref>] [--wait [<min>]] [--leg <os>]   (min 1..60, default 20; os as gate (<os>), e.g. ubuntu-latest)\n';
const EXIT = { green: 0, red: 1, pending: 4, none: 5, unread: 6 };
const POLL_MS = 30_000;
const DEFAULT_WAIT_MIN = 20;

/** `{ ref, wait, leg }` from argv, or null when it is not the usage. `wait` is minutes, 0 without `--wait`. */
function parse(argv) {
  let ref;
  let wait;
  let leg;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--leg') {
      if (leg !== undefined || !LEG.test(argv[i + 1] ?? '')) return null;
      leg = argv[(i += 1)];
    } else if (arg === '--wait') {
      if (wait !== undefined) return null;
      // The next word is the minutes when it is one or two digits, else a bare --wait and the word is the ref
      // (git abbreviates to at least four characters, so an all-digit short sha is still a ref).
      if (/^\d{1,2}$/.test(argv[i + 1] ?? '')) {
        wait = Number(argv[(i += 1)]);
        if (!Number.isInteger(wait) || wait < 1 || wait > 60) return null;
      } else wait = DEFAULT_WAIT_MIN;
    } else if (arg.startsWith('-') || ref !== undefined) return null;
    else ref = arg;
  }
  return { ref: ref ?? 'HEAD', wait: wait ?? 0, leg };
}

/** `ciConfigured`, or true when the tree cannot be read. */
function configuredAt(git, sha) {
  try {
    return ciConfigured(git, sha);
  } catch {
    return true;
  }
}

/**
 * Logs a settled CI answer of `sha` in the test ledger, on the run branch git has there: a red one once, and a green one
 * only after a red, which it clears; so a CI that stays green logs nothing. Answers the branch it logged, or null (run-facts S3).
 */
function logCi({ state, leg }, sha, { git, home }) {
  if (home === null || !(state === 'red' || (state === 'green' && leg === undefined))) return null;
  try {
    const names = git(['for-each-ref', '--points-at', sha, '--format=%(refname)', 'refs/heads', 'refs/remotes']).split('\n');
    const branch = names.map((name) => name.trim().replace(/^refs\/(?:heads|remotes\/[^/]+)\//, '')).find((name) => slugOf(name) !== null);
    if (branch === undefined) return null;
    const last = testRunsFor({ slug: slugOf(branch), home }).findLast((row) => row.where === 'ci' && row.branch === branch);
    const wasRed = last !== undefined && last.exit !== 0;
    if (state === 'green' ? !wasRed : wasRed && last.sha === sha) return null;
    recordRun({ where: 'ci', branch, sha, exit: state === 'green' ? 0 : 1 }, { home });
    return branch;
  } catch {
    return null; // The answer is already printed; a ledger or a git that fails must not change it.
  }
}

/** The exit code of `pilot checks`; prints one Check line on stdout, or the usage on stderr (exit 2). */
export async function main(argv, {
  cwd = process.cwd(),
  host,
  git = (args) => gitAt(cwd, ...args),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
  hold = holdCrew,
  home,
  tell = sendFact,
} = {}) {
  const args = parse(argv);
  if (args === null) {
    process.stderr.write(USAGE);
    return 2;
  }
  let sha;
  try {
    sha = git(['rev-parse', '--verify', '--quiet', `${args.ref}^{commit}`]).trim();
  } catch {
    process.stderr.write(`pilot checks: ${JSON.stringify(args.ref)} is not a commit here\n${USAGE}`);
    return 2;
  }
  let verdict;
  try {
    const reader = host === undefined ? hostFor(cwd, { git }) : host;
    const deadline = now() + args.wait * 60_000;
    verdict = checksAt({ host: reader, sha, leg: args.leg });
    // Pending waits, and none where CI is configured at the sha (runs not yet registered; an unreadable tree counts
    // as configured, as at the gate). Jobs skipped or called off, no host, unread or a settled state ends it at once; unread is never green.
    let configured;
    const waits = (said) => said.state === 'pending' || (said.state === 'none' && said.why === undefined && !judgedNothing(said) && (configured ??= configuredAt(git, sha)));
    // The wait holds the crew seen while it polls (idle-nag-wait A1), opened at its first sleep and released at its end.
    let release;
    try {
      while (now() + POLL_MS < deadline && waits(verdict)) {
        release ??= hold(cwd);
        await sleep(POLL_MS);
        verdict = checksAt({ host: reader, sha, leg: args.leg });
      }
    } finally {
      release?.();
    }
  } catch (err) {
    // A host that cannot be chosen (a bad pilot.host) is unread, never green.
    verdict = { state: 'unread', sha, why: String(err?.message ?? err).split(/\r?\n/)[0], leg: args.leg };
  }
  process.stdout.write(`${checkLine(verdict)}\n`);
  const branch = logCi(verdict, sha, { git, home: ledgerHome(home) });
  if (branch !== null) await tell({ cwd, kind: 'tested', branch });
  return EXIT[verdict.state];
}
