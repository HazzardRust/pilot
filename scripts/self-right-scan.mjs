/**
 * The scan (self-right spec 2, 11, 12; L6, L9, A9): finds red CI on the pilot branch and on each feature branch no crew
 * holds, has the host re-run its failed jobs once, and opens a right on what is still red. The deck's clock (`tickScan`)
 * runs this file by path, one child per repository, so no host or git call is on the deck's own thread. A scan reads
 * once and exits. Only a branch with an open pull request is read: a feature branch's CI runs on nothing else.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { atomicWriteFileSync } from '../hooks/lib/atomic-write.js';
import { pauseOf } from '../deck/deck-pause.mjs';
import { hostFor } from '../deck/host.mjs';
import { KIND_TICKET, isOpen, isPaused, repoKey, sameRepo, stateOf } from '../deck/items.mjs';
import { oneLine } from '../deck/one-line.mjs';
import { neverGranted } from '../deck/recut.mjs';
import { endedRight, eventsOf, isRightBranch, openRight, rerunsDir, rightsOf } from '../deck/rights.mjs';
import { recordTicket, repoOf } from '../deck/runs.mjs';
import { startProgram } from '../deck/starter.mjs';
import { deckSnapshot } from '../deck/store-snapshot.mjs';
import { listItems, listStoredRuns, recordsFor } from '../deck/store.mjs';
import { firstLine, git as gitIn, pilotBranch } from './pilot-branch.mjs';
import { tipOf } from './remotes.mjs';

const SELF = fileURLToPath(import.meta.url);

/** How often every repository is scanned: a red is noticed within 10 minutes (spec 2), a scan and the re-run it asks for. */
export const SCAN_EVERY_MS = 5 * 60_000;
/** How long the host may take to show a re-run it was asked for: until then the old red still reads as the newest. */
const RERUN_SHOWS_MS = 2 * 60_000;
/** The same check red this soon after its fix is a case, never a second right (spec 11). */
const LOOP_MS = 24 * 60 * 60_000;
const MAX_LINE_CHARS = 200;

const short = (sha) => sha.slice(0, 7);
/** The repository a session's directory belongs to: a session in a worktree registers, and posts its tickets, under that. */
const homeOf = (dir) => repoOf(dir) ?? dir;

/**
 * Whether a crew has `branch` (E2): an open ticket's run record or plan names it. A signed ticket no co-pilot ever had,
 * and a paused one, have no crew. Every other counts, a planning one too, since its architect or a build with no signed
 * plan may be on the branch: a held branch missed is a red left alone, a wrong one is two agents on it.
 */
export function heldBranch(items, records, branch) {
  const tickets = new Set(records.filter((record) => record.branch === branch).map(recordTicket));
  return items.some((item) => item.kind === KIND_TICKET && isOpen(item) && !isPaused(item)
    && (tickets.has(item.id) || item.plan?.branch === branch) && !(stateOf(item) === 'yellow' && neverGranted(item)));
}

/** The checks on `sha` less the cancelled ones, which judged nothing; none, and a line, when the host does not answer (E3). */
function checksOn(host, sha, log) {
  try {
    return host.checks(sha).filter(({ cancelled }) => !cancelled);
  } catch (err) {
    log(`self-right: checks unread at ${short(sha)}: ${firstLine(err)}`);
    return [];
  }
}

/**
 * The pilot branch, and each feature branch of this repository with an open pull request of this user's, as
 * `[branch, sha]`: another author's pull request never reaches an agent here.
 */
function branchTips(host, git) {
  const pilot = pilotBranch(git);
  const features = host.reviews({ state: 'open', mine: true }).filter(({ head, crossRepo }) => !crossRepo && head.startsWith('feat/') && isRightBranch(head));
  return new Map([[pilot, tipOf(git, pilot)], ...features.map(({ head, headSha }) => [head, headSha])]);
}

/**
 * Each failed CI run on the tip of a branch that no crew and no running right holds, by its first failed check, `checks`
 * naming them all. A tip with a check still going is left to finish, since the host re-runs nothing before that. `only` narrows it to one branch.
 */
export function redBranches({ host, git, items, records = [], rights, only, log = console.error }) {
  const righted = new Set(rights.filter(({ state }) => state !== 'ended').map(({ cause }) => cause.branch));
  return [...branchTips(host, git)].flatMap(([branch, sha]) => {
    if ((only !== undefined && branch !== only) || righted.has(branch) || heldBranch(items, records, branch)) return [];
    const checks = checksOn(host, sha, log);
    if (checks.some(({ outcome }) => outcome === 'pending')) return [];
    const byRun = new Map();
    for (const { name, runId, timedOut } of checks.filter(({ outcome }) => outcome === 'fail')) {
      if (runId === undefined) log(`self-right: ${oneLine(name, MAX_LINE_CHARS)} is red on ${branch} and names no run to re-run`);
      else if (byRun.has(runId)) byRun.get(runId).checks.push(name);
      else byRun.set(runId, { branch, sha, check: name, checks: [name], runId });
      if (runId !== undefined && timedOut !== undefined) byRun.get(runId).timedOut = `${name}: ${timedOut}`;
    }
    return [...byRun.values()];
  });
}

/** One file per re-run asked for, by its run's id, so no run is re-run twice whatever became of the first scan. */
const writeRerun = (rerun) => atomicWriteFileSync(path.join(rerunsDir(), `${rerun.runId}.json`), JSON.stringify(rerun));

/** Every re-run asked for. One that cannot be read throws: taken for none, its run would be re-run again. */
function readReruns() {
  fs.mkdirSync(rerunsDir(), { recursive: true });
  return fs.readdirSync(rerunsDir()).filter((name) => /^\d+\.json$/.test(name)).map((name) => JSON.parse(fs.readFileSync(path.join(rerunsDir(), name), 'utf8')));
}

/** The failed jobs' log, or why there is none: the agent can still run the tests. */
function logOf(host, { check, runId, timedOut }) {
  try {
    return [host.failedLog(runId), timedOut].filter(Boolean).join('\n') || `${check} failed and printed nothing`;
  } catch (err) {
    return `${check} failed, and its log could not be read: ${firstLine(err)}`;
  }
}

/** Open a right on a check still red after its re-run, or a case where its last fix did not hold (spec 11). */
function openOn(repo, red, { host, git, open, rights, now, log }) {
  const { branch, sha, check, checks } = red;
  // By any check the run failed: the host promises no order, and a fix may leave one of two jobs red.
  const past = rights.filter(({ cause }) => cause.kind === 'check' && cause.branch === branch && cause.checks.some((name) => checks.includes(name)));
  if (past.some(({ cause }) => cause.base === sha)) return; // one right for a commit, however it ended
  const lately = past.flatMap(({ id }) => eventsOf(id)).filter(({ at }) => now() - Date.parse(at) < LOOP_MS);
  if (lately.some((event) => event.type === 'ended' && event.case !== undefined)) return; // its analyst has it
  const cause = { kind: 'check', branch, base: sha, check, checks, text: logOf(host, red) };
  const fix = lately.findLast(({ type }) => type === 'landed');
  if (fix !== undefined) {
    const line = oneLine(`Self-right: ${check} is red again on ${branch} within 24 hours of its fix`, MAX_LINE_CHARS);
    endedRight(repo, cause, { line, case: `Its last fix landed as ${short(fix.sha)} and did not hold.` });
    return;
  }
  if (tipOf(git, branch) !== sha) return; // pushed to since: the next scan reads the new tip
  const { refused } = open(repo, cause);
  if (refused) log(`self-right: no right on ${branch}: ${refused}`);
}

/** The line of each check that went green on its re-run (E1). Past a day nobody is waiting to hear it. */
function noteFlakes(repo, reruns, { host, now, log }) {
  for (const rerun of reruns) {
    const { branch, sha, check, checks, at, settled } = rerun;
    if (settled || !sameRepo(rerun.repo, repo) || now() - Date.parse(at) >= LOOP_MS) continue;
    const again = checksOn(host, sha, log).filter(({ name }) => checks.includes(name));
    if (again.length === 0 || again.some(({ outcome }) => outcome !== 'pass')) continue;
    const line = oneLine(`Self-right: ${check} was flaky on ${branch}, green on a re-run`, MAX_LINE_CHARS);
    endedRight(repo, { kind: 'check', branch, base: sha, check, checks, text: `${check} failed at ${short(sha)}, then passed on a re-run of the same commit.` }, { line });
    writeRerun({ ...rerun, settled: true });
  }
}

/**
 * One scan of `repo`: a red run is re-run once and recorded, and one still red after that opens a right. The record is
 * written first, so a re-run the host refuses or a crash is never asked for twice, and its red opens a right next time.
 */
export function scan(repo, {
  git = (args) => gitIn(repo, ...args), host = hostFor(repo), open = openRight, now = Date.now, log = console.error, only,
  items = listItems().filter((item) => sameRepo(homeOf(item.repo), repo)),
  records = [...new Set([repo, ...items.map((item) => item.repo)])].flatMap(recordsFor),
} = {}) {
  if (host?.rerunFailed === undefined) return; // no host, or GitLab, which is out of scope
  const rights = rightsOf(repo);
  const reruns = readReruns();
  for (const red of redBranches({ host, git, items, records, rights, only, log })) {
    try {
      const asked = reruns.find(({ runId }) => runId === red.runId);
      if (asked === undefined) {
        writeRerun({ ...red, repo, at: new Date(now()).toISOString() });
        host.rerunFailed(red.runId);
      } else if (now() - Date.parse(asked.at) >= RERUN_SHOWS_MS) {
        asked.settled = true;
        writeRerun(asked);
        openOn(repo, red, { host, git, open, rights, now, log });
      }
    } catch (err) {
      log(`self-right: ${oneLine(red.check, MAX_LINE_CHARS)} on ${red.branch}: ${firstLine(err)}`);
    }
  }
  noteFlakes(repo, reruns, { host, now, log });
}

/** The repositories whose scan is still running, by key. */
const scanning = new Set();

/** Start `repo`'s scan, its lines in the deck's log. One that outlives the clock is ended, so a hung host holds nothing. */
function startScan(repo, { spawn, env, log }) {
  const key = repoKey(repo);
  if (scanning.has(key)) return;
  const child = spawn(process.execPath, [SELF, repo], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, timeout: SCAN_EVERY_MS, env });
  scanning.add(key);
  // It opens the deck's store, so it ends with the deck, as a backup does.
  const end = () => child.kill();
  process.once('exit', end);
  let said = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { said += chunk; });
  child.on('error', (err) => {
    process.off('exit', end);
    scanning.delete(key);
    log(`[deck] the self-right scan of ${repo} failed: ${err.message}`);
  });
  child.on('close', (code, signal) => {
    process.off('exit', end);
    scanning.delete(key);
    for (const line of said.split('\n').filter(Boolean)) log(`[deck] ${oneLine(line)}`);
    if (signal) log(`[deck] the self-right scan of ${repo} was ended by ${signal}`);
  });
}

/**
 * The clock's one tick: a scan of each repository a session of the last two days ran in, a worktree's being its
 * repository, whose tickets say what is held. Never throws. None while the
 * deck is paused (L7). A scratch deck's store knows no crew of the user's deck, so with `PILOT_SELF_RIGHT=1` it still
 * scans only the one branch `PILOT_SELF_RIGHT_BRANCH` names, and nothing without it (L9).
 */
export function tickScan({ scratch = false, env = process.env, spawn = startProgram, log = (line) => console.error(line) } = {}) {
  if (scratch && !(env.PILOT_SELF_RIGHT === '1' && env.PILOT_SELF_RIGHT_BRANCH)) return;
  try {
    const deck = deckSnapshot();
    if (pauseOf(deck) !== null) return;
    const repos = new Map(listStoredRuns(deck).map(({ repo }) => path.resolve(homeOf(repo))).map((repo) => [repoKey(repo), repo]));
    for (const repo of repos.values()) startScan(repo, { spawn, env, log });
  } catch (err) {
    log(`[deck] the self-right scan could not start: ${err.message}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , repo] = process.argv;
  try {
    scan(repo, { only: process.env.PILOT_SELF_RIGHT_BRANCH });
  } catch (err) {
    console.error(`self-right: ${repo} could not be scanned: ${firstLine(err)}`);
    process.exitCode = 1;
  }
}
