/**
 * The evidence run (fundamentalist-evidence S1; spec 2, L2, L3, A5, A8):
 *
 *   pilot evidence --dir <abs worktree> --base <ref> --out <abs file>
 *
 * checks out `--dir`'s HEAD detached into a throwaway worktree under the temp directory, installs it there
 * (the repository's own install, `repo-tools.mjs`, with a manager's scripts off and a scratch HOME), runs each test
 * file the gate's selection since `--base` names by the repository's own one-file command, one process per file
 * with its own NODE_V8_COVERAGE dir and up to four at a time, and writes `Diff coverage: …` and a last line `evidence: done` to `--out`. A red test
 * file still gives its coverage and is named baseline-red. Nothing runs in `--dir`: git only adds and removes
 * the throwaway worktree through it. Nothing is fetched beyond what that install fetches.
 *
 * Then (S2; spec 1, 7, 8, L4, A4) one mutant per covered changed line (`lineMutant`), at most MAX_MUTANTS, each
 * written into the throwaway worktree, checked with `node --check` and run against the green files that covered
 * its line, giving `Diff mutation: …` and a `Survived:` line per survivor. A state module is never mutated.
 *
 * SIGINT or SIGTERM (S6) stops every child, removes the throwaway worktree and temp dir, and leaves
 * `evidence: not run: interrupted` in `--out`.
 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import platform from '../hooks/lib/platform.js';
import { findCredential } from '../deck/credential.mjs';
import { BASE, diffCoverage, formatDiffCoverage } from './diff-coverage.mjs';
import { lineMutant } from './mutants.mjs';
import { toolsIn } from './repo-tools.mjs';
import { selectTests } from './select-tests.mjs';
import { shownCommand } from './tools-cli.mjs';

const MINUTE = 60_000;
const BUDGETS = { coverageMs: 20 * MINUTE, mutationMs: 10 * MINUTE, mutantMs: MINUTE };
const WIDTH = 4;
const DONE = 'evidence: done';
const INTERRUPTED = 'evidence: not run: interrupted';
/** The most mutants one run scores (A4); the rest are counted as left over. */
const MAX_MUTANTS = 40;
/** The deck modules holding the store path, home, port, secret or env overrides (spec 8): never mutated. */
const STATE_MODULES = ['deck/store.mjs', 'deck/client.mjs', 'deck/daemon.mjs', 'deck/server.mjs', 'deck/store-dir.mjs', 'hooks/lib/deck-secret.js'];
const USAGE = 'usage: pilot evidence --dir <abs worktree> --base <ref> --out <abs file>';

/** A refusal before any process starts: the CLI's exit 2. */
function usage(message) {
  return Object.assign(new Error(message), { usage: true });
}

/** `env` without git's repository overrides (`GIT_DIR`, `GIT_WORK_TREE`, …), which a hook or alias caller would pass down. */
const gitless = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !/^GIT_/i.test(name)));

/** npm's default cache under the real home, which a scratch HOME would otherwise move. */
const npmCache = () => (platform.isWindows()
  ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'npm-cache')
  : path.join(os.homedir(), '.npm'));

/** Corepack's default home under the real one, where it keeps the managers it has fetched (A12). */
const corepackHome = () => path.join(platform.isWindows()
  ? process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local')
  : process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), '.cache'), 'node', 'corepack');

/** Stops a process this run started and every process under it (off Windows, the group it leads). */
function stop(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  try {
    platform.killTree(child.pid, { group: true });
  } catch {
    child.kill('SIGKILL');
  }
}

/**
 * Runs `start`, a command for the shell or an argument list for this node, to its exit, or kills it at `ms` or when
 * `signal` aborts: `{ code, timedOut, output }`.
 * Once `signal` has aborted nothing more starts.
 */
function run(start, { cwd, env, ms, signal }) {
  if (signal?.aborted) return Promise.resolve({ code: null, timedOut: false, output: 'interrupted' });
  return new Promise((resolve) => {
    const shell = typeof start === 'string';
    const [program, args] = shell ? [start, []] : [process.execPath, start];
    const child = spawn(program, args, { cwd, env, shell, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !platform.isWindows() });
    let output = '';
    const keep = (chunk) => { output = (output + chunk).slice(-4000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; stop(child); }, Math.max(0, ms));
    const abort = () => stop(child);
    signal?.addEventListener('abort', abort, { once: true });
    child.on('error', (err) => { output += err.message; });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      resolve({ code, timedOut, output });
    });
  });
}

/** A loopback port nothing listens on, so a child's deck client or daemon never reaches the live deck on 4321. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * Coverage of `dir`'s HEAD against `base`, measured in a throwaway worktree. Rejects with `usage: true` on a bad
 * argument before any process starts; otherwise resolves, with `coverage.notRun` naming why when no figure came.
 */
export async function runEvidence({ dir, base, out, budgets = {}, signal }) {
  if (typeof base !== 'string' || !BASE.test(base)) throw usage(`pilot evidence: base ${JSON.stringify(base)} is not a ref`);
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    throw usage(`pilot evidence: --dir ${JSON.stringify(dir)} is not an absolute directory`);
  }
  if (typeof out !== 'string' || !path.isAbsolute(out)) throw usage(`pilot evidence: --out ${JSON.stringify(out)} is not an absolute path`);
  const { coverageMs, mutationMs, mutantMs } = { ...BUDGETS, ...budgets };
  const started = Date.now();
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-evidence-')));
  const tree = path.join(tmp, 'tree');
  const home = path.join(tmp, 'home');
  fs.mkdirSync(home);
  const git = (cwd, args) => execFileSync('git', args, { cwd, env: gitless(process.env), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let added = false;
  try {
    // No hook of `--dir`'s repository runs on the checkout: nothing runs in `--dir`.
    fs.mkdirSync(path.join(tmp, 'no-hooks'));
    git(dir, ['-c', `core.hooksPath=${path.join(tmp, 'no-hooks')}`, 'worktree', 'add', '--detach', '--quiet', tree, 'HEAD']);
    added = true;
    const { coverage, commands, env } = await measure({ tree, tmp, home, base, deadline: started + coverageMs, signal });
    // An interrupted run's counts are partial: `--out` says so, after the cleanup below, rather than print them.
    if (signal?.aborted) return { interrupted: true };
    const mutation = coverage.notRun
      ? { notRun: 'no coverage to choose mutants from' }
      : await mutate({ tree, coverage, commands, env, deadline: Date.now() + mutationMs, mutantMs, signal });
    if (signal?.aborted) return { interrupted: true };
    const evidence = { coverage, mutation };
    fs.writeFileSync(out, `${formatEvidence(evidence)}\n${DONE}\n`);
    return evidence;
  } finally {
    // Each step is tried whatever the last did, so a locked file cannot leave the temp dir or the registration behind.
    if (added) {
      try {
        git(dir, ['worktree', 'remove', '--force', tree]);
      } catch {}
    }
    try {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
    } finally {
      if (added) {
        try {
          git(dir, ['worktree', 'prune']);
        } catch {}
      }
      if (signal?.aborted) fs.writeFileSync(out, `${INTERRUPTED}\n`);
    }
  }
}

/** A manager's install with its scripts off, as each spells that; a `pilot.install` as it is written. */
function scriptless({ command, from }) {
  if (from === 'pilot.install') return command;
  return `${command} ${command.endsWith('--immutable') ? '--mode=skip-build' : '--ignore-scripts'}`;
}

/**
 * Select, install, run each selected file under its own coverage dir, then attribute the changed lines:
 * `{ coverage, commands, env }`, where `commands` maps each selected file to the command that runs it and `env` is the
 * one every test run gets.
 */
async function measure({ tree, tmp, home, base, deadline, signal }) {
  // A scratch HOME, deck dir and deck port, so neither the install nor a (mutated) test writes the user's store or reaches
  // the live deck; npm's cache and corepack's home stay real, and so do rustup's and cargo's homes, without which a
  // gate that builds Rust finds no default toolchain.
  const env = {
    ...gitless(process.env),
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    npm_config_cache: process.env.npm_config_cache ?? npmCache(),
    COREPACK_HOME: process.env.COREPACK_HOME ?? corepackHome(),
    RUSTUP_HOME: process.env.RUSTUP_HOME ?? path.join(os.homedir(), '.rustup'),
    CARGO_HOME: process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo'),
    PILOT_DECK_DIR: path.join(home, 'deck'),
    PILOT_DECK_PORT: String(await freePort()),
  };
  delete env.PILOT_DECK_HOST;
  // A `node --test` parent's context would turn the project's own runner into its silent child, green whatever ran.
  delete env.NODE_V8_COVERAGE;
  delete env.NODE_TEST_CONTEXT;
  const selection = selectTests({ cwd: tree, since: base, scope: 'slice' });
  if (!selection.files) return { coverage: { notRun: `no selection: ${selection.reason}` } };
  const files = selection.files.map((file) => path.relative(tree, file).split(path.sep).join('/'));
  if (files.length === 0) return { coverage: { notRun: "no Node test file reaches the change; read the project's own coverage" } };
  const tools = toolsIn(tree, env);
  const commands = new Map();
  for (const file of files) {
    let one;
    try {
      one = tools.testFile(file);
    } catch (err) {
      return { coverage: { notRun: err.message } };
    }
    if (one.missing) return { coverage: { notRun: one.missing } };
    commands.set(file, one.command);
  }
  const { install } = tools;
  if (install?.missing) return { coverage: { notRun: install.missing } };
  if (install) {
    const { code, timedOut, output } = await run(scriptless(install), { cwd: tree, env, ms: deadline - Date.now(), signal });
    const why = lastLine(output);
    if (code !== 0) return { coverage: { notRun: `install failed (${shownCommand(install)} exit ${code}${timedOut ? ', timed out' : ''}): ${findCredential(why) ? 'its output was withheld' : why}` } };
  }
  const v8Dirs = new Map();
  const baselineRed = [];
  let left = 0;
  const queue = [...files];
  const worker = async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      if (Date.now() >= deadline || signal?.aborted) {
        left++;
        continue;
      }
      const v8Dir = path.join(tmp, 'v8', String(files.indexOf(file)));
      fs.mkdirSync(v8Dir, { recursive: true });
      const result = await run(commands.get(file), { cwd: tree, env: { ...env, NODE_V8_COVERAGE: v8Dir }, ms: deadline - Date.now(), signal });
      if (result.timedOut) left++;
      else {
        v8Dirs.set(file, v8Dir);
        if (result.code !== 0) baselineRed.push(file);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(WIDTH, files.length) }, worker));
  if (signal?.aborted) return { coverage: { notRun: 'interrupted' } };
  // Files finish in any order; attribution and the red list read in selection order.
  const ordered = new Map(files.filter((f) => v8Dirs.has(f)).map((f) => [f, v8Dirs.get(f)]));
  const { covered, total, files: lines, notMeasured } = diffCoverage({ cwd: tree, v8Dirs: ordered, base });
  const coverage = { covered, total, files: lines, notMeasured, baselineRed: files.filter((f) => baselineRed.includes(f)), selected: files.length, left };
  return { coverage, commands, env };
}

/** True for a file whose mutant could reach the user's own state: a deck store or secret module. */
const isStateModule = (file) => STATE_MODULES.some((name) => file === name || file.endsWith(`/${name}`));

/** `text` with `mutant` applied at its column. */
const applied = (text, { col, from, to }) => text.slice(0, col) + to + text.slice(col + from.length);

/**
 * One mutant per covered changed line, at most MAX_MUTANTS spread over the files in diff order, each written into
 * the throwaway worktree, checked with `node --check`, run against the green selected files that covered its line,
 * and restored. A baseline-red file kills nothing, so a line covered only by red files is not a candidate.
 */
async function mutate({ tree, coverage, commands, env, deadline, mutantMs, signal }) {
  const red = new Set(coverage.baselineRed);
  const skipped = [];
  const byFile = [];
  for (const { file, lines } of coverage.files) {
    if (commands.has(file)) continue;
    const abs = path.join(tree, file);
    // Only a regular file inside the throwaway worktree is ever written.
    if (fs.lstatSync(abs).isSymbolicLink() || !fs.realpathSync.native(abs).startsWith(tree + path.sep)) {
      skipped.push({ file, why: 'outside the worktree' });
      continue;
    }
    const source = fs.readFileSync(abs, 'utf8');
    if (isStateModule(file)) {
      skipped.push({ file, why: 'state module' });
      continue;
    }
    const text = source.split('\n');
    const candidates = [];
    for (const { n, coveredBy } of lines) {
      const green = coveredBy.filter((test) => !red.has(test));
      const mutant = green.length ? lineMutant(text[n - 1]) : null;
      if (mutant) candidates.push({ file, abs, source, text, line: n, mutant, tests: green });
    }
    if (candidates.length) byFile.push(candidates);
  }
  const order = [];
  for (let i = 0; byFile.some((c) => i < c.length); i++) for (const c of byFile) if (i < c.length) order.push(c[i]);
  const chosen = order.slice(0, MAX_MUTANTS);
  const result = { killed: 0, survived: [], timedOut: 0, unviable: 0, untested: order.length - chosen.length, skipped };
  for (const { file, abs, source, text, line, mutant, tests: covering } of chosen) {
    if (signal?.aborted) break;
    const now = Date.now();
    if (now >= deadline) {
      result.untested++;
      continue;
    }
    // A run cut short by the phase budget, not the mutant's own, leaves the mutant untested rather than timed out.
    const cappedByPhase = deadline < now + mutantMs;
    const until = Math.min(deadline, now + mutantMs);
    const mutated = text.slice();
    mutated[line - 1] = applied(text[line - 1], mutant);
    try {
      fs.writeFileSync(abs, mutated.join('\n'));
      const check = await run(['--check', abs], { cwd: tree, env, ms: until - Date.now(), signal });
      if (check.timedOut) {
        result[cappedByPhase ? 'untested' : 'timedOut']++;
        continue;
      }
      if (check.code !== 0) {
        result.unviable++;
        continue;
      }
      const queue = [...covering];
      const runs = [];
      const worker = async () => {
        for (let test = queue.shift(); test !== undefined; test = queue.shift()) {
          runs.push(await run(commands.get(test), { cwd: tree, env, ms: until - Date.now(), signal }));
        }
      };
      await Promise.all(Array.from({ length: Math.min(WIDTH, covering.length) }, worker));
      if (runs.some((r) => !r.timedOut && r.code !== 0)) result.killed++;
      else if (runs.some((r) => r.timedOut)) result[cappedByPhase ? 'untested' : 'timedOut']++;
      else result.survived.push({ file, line, from: mutant.from, to: mutant.to });
    } finally {
      fs.writeFileSync(abs, source);
    }
  }
  return result;
}

const lastLine = (text) => text.trim().split('\n').at(-1)?.trim() ?? '';

/** The text `--out` holds above its last line. */
function formatEvidence({ coverage, mutation }) {
  const lines = [];
  if (coverage.notRun) lines.push(`Diff coverage: not run (${coverage.notRun})`);
  else {
    lines.push(formatDiffCoverage(coverage));
    lines.push(`Selected test files: ${coverage.selected}`);
    if (coverage.baselineRed.length) lines.push(`Baseline-red test files: ${coverage.baselineRed.join(', ')}`);
    if (coverage.left) lines.push(`Coverage budget spent: ${coverage.left} of ${coverage.selected} test files not run`);
  }
  if (mutation.notRun) lines.push(`Diff mutation: not run (${mutation.notRun})`);
  else {
    const { killed, survived, timedOut, unviable, untested, skipped } = mutation;
    const tried = killed + survived.length + timedOut + unviable;
    lines.push(`Diff mutation: ${killed} killed of ${tried} mutants (${survived.length} survived, ${timedOut} timed out, ${unviable} unviable, ${untested} left over budget)`);
    for (const s of survived) lines.push(`Survived: ${s.file}:${s.line} ${s.from} → ${s.to}`);
    for (const s of skipped) lines.push(`Not mutated: ${s.file} (${s.why}, not mutated)`);
  }
  return lines.join('\n');
}

/** The CLI: 0 with a result in `--out`, 2 on usage, 1 when the run itself failed (its error then in `--out`). */
export async function main(args) {
  const opts = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = { '--dir': 'dir', '--base': 'base', '--out': 'out' }[args[i]];
    if (!name || args[i + 1] === undefined || name in opts) {
      process.stderr.write(`${USAGE}\n`);
      return 2;
    }
    opts[name] = args[i + 1];
  }
  // SIGINT or SIGTERM stops the children and lets runEvidence's cleanup run, where the default would exit at once
  // and leave the throwaway worktree, its temp dir and the test processes behind.
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  const signals = ['SIGINT', 'SIGTERM'];
  for (const name of signals) process.on(name, interrupt);
  try {
    const evidence = await runEvidence({ ...opts, signal: controller.signal });
    if (evidence.interrupted) {
      process.stderr.write(`pilot evidence: interrupted; ${opts.out} says so\n`);
      return 130;
    }
    process.stdout.write(`${formatEvidence(evidence)}\n`);
    return 0;
  } catch (err) {
    if (controller.signal.aborted) {
      process.stderr.write(`pilot evidence: interrupted (${err.message})\n`);
      return 130;
    }
    if (err.usage) {
      process.stderr.write(`${err.message}\n${USAGE}\n`);
      return 2;
    }
    process.stderr.write(`pilot evidence: ${err.message}\n`);
    try {
      fs.writeFileSync(opts.out, `Diff coverage: not run (${lastLine(err.message)})\n${DONE}\n`);
    } catch (write) {
      process.stderr.write(`pilot evidence: cannot write ${opts.out}: ${write.message}\n`);
    }
    return 1;
  } finally {
    for (const name of signals) process.off(name, interrupt);
  }
}
