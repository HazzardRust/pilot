/**
 * The evidence run (fundamentalist-evidence S1; spec 2, L2, L3, A5, A8):
 *
 *   pilot evidence --dir <abs worktree> --base <ref> --out <abs file>
 *
 * checks out `--dir`'s HEAD detached into a throwaway worktree under the temp directory, installs it there
 * (`npm ci --ignore-scripts`, a scratch HOME), runs each test file the gate's selection since `--base` names
 * through the project's own `npm test -- <file>`, one process per file with its own NODE_V8_COVERAGE dir and
 * up to four at a time, and writes `Diff coverage: …` and a last line `evidence: done` to `--out`. A red test
 * file still gives its coverage and is named baseline-red. Nothing runs in `--dir`: git only adds and removes
 * the throwaway worktree through it. Nothing is fetched beyond what `npm ci` installs from the lockfile.
 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import platform from '../hooks/lib/platform.js';
import { BASE, diffCoverage, formatDiffCoverage } from './diff-coverage.mjs';
import { selectTests } from './select-tests.mjs';

const MINUTE = 60_000;
const BUDGETS = { coverageMs: 20 * MINUTE, mutationMs: 10 * MINUTE, mutantMs: MINUTE };
const WIDTH = 4;
const DONE = 'evidence: done';
const USAGE = 'usage: pilot evidence --dir <abs worktree> --base <ref> --out <abs file>';

/** A refusal before any process starts: the CLI's exit 2. */
function usage(message) {
  return Object.assign(new Error(message), { usage: true });
}

/** npm's own entry, run by this node so no shell resolves `npm.cmd` on Windows; null when not found. */
function npmCli() {
  const bin = path.dirname(process.execPath);
  const candidates = [
    process.env.npm_execpath,
    path.join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  return candidates.find((p) => p && /npm-cli\.js$/.test(p) && fs.existsSync(p)) ?? null;
}

/** `env` without git's repository overrides (`GIT_DIR`, `GIT_WORK_TREE`, …), which a hook or alias caller would pass down. */
const gitless = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !/^GIT_/i.test(name)));

/** npm's default cache under the real home, which a scratch HOME would otherwise move. */
const npmCache = () => (platform.isWindows()
  ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'npm-cache')
  : path.join(os.homedir(), '.npm'));

/** Stops a process this run started and every process under it (off Windows, the group it leads). */
function stop(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  try {
    platform.killTree(child.pid, { group: true });
  } catch {
    child.kill('SIGKILL');
  }
}

/** Runs `node <args>` to its exit, or kills it at `ms`: `{ code, timedOut, output }`. */
function run(args, { cwd, env, ms }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !platform.isWindows() });
    let output = '';
    const keep = (chunk) => { output = (output + chunk).slice(-4000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; stop(child); }, Math.max(0, ms));
    child.on('error', (err) => { output += err.message; });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, timedOut, output }); });
  });
}

/**
 * Coverage of `dir`'s HEAD against `base`, measured in a throwaway worktree. Rejects with `usage: true` on a bad
 * argument before any process starts; otherwise resolves, with `coverage.notRun` naming why when no figure came.
 */
export async function runEvidence({ dir, base, out, budgets = {} }) {
  if (typeof base !== 'string' || !BASE.test(base)) throw usage(`pilot evidence: base ${JSON.stringify(base)} is not a ref`);
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    throw usage(`pilot evidence: --dir ${JSON.stringify(dir)} is not an absolute directory`);
  }
  if (typeof out !== 'string' || !path.isAbsolute(out)) throw usage(`pilot evidence: --out ${JSON.stringify(out)} is not an absolute path`);
  const { coverageMs } = { ...BUDGETS, ...budgets };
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
    const coverage = await measure({ tree, tmp, home, base, deadline: started + coverageMs });
    const evidence = { coverage, mutation: { notRun: 'diff mutation is not built yet (fundamentalist-evidence S2)' } };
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
    }
  }
}

/** Install, select, run each selected file under its own coverage dir, then attribute the changed lines. */
async function measure({ tree, tmp, home, base, deadline }) {
  const npm = npmCli();
  if (npm === null) return { notRun: 'npm-cli.js not found beside this node' };
  // A scratch HOME, so neither npm nor a test writes the user's (the deck's home store included); npm's cache stays real.
  const env = {
    ...gitless(process.env),
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    npm_config_cache: process.env.npm_config_cache ?? npmCache(),
  };
  // A `node --test` parent's context would turn the project's own runner into its silent child, green whatever ran.
  delete env.NODE_V8_COVERAGE;
  delete env.NODE_TEST_CONTEXT;
  if (fs.existsSync(path.join(tree, 'package.json'))) {
    const install = await run([npm, 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: tree, env, ms: deadline - Date.now() });
    if (install.code !== 0) return { notRun: `install failed (npm ci exit ${install.code}${install.timedOut ? ', timed out' : ''}): ${lastLine(install.output)}` };
  }
  const selection = selectTests({ cwd: tree, since: base, scope: 'slice' });
  if (!selection.files) return { notRun: `no selection: ${selection.reason}` };
  const files = selection.files.map((file) => path.relative(tree, file).split(path.sep).join('/'));
  const v8Dirs = new Map();
  const baselineRed = [];
  let left = 0;
  const queue = [...files];
  const worker = async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      if (Date.now() >= deadline) {
        left++;
        continue;
      }
      const v8Dir = path.join(tmp, 'v8', String(files.indexOf(file)));
      fs.mkdirSync(v8Dir, { recursive: true });
      const result = await run([npm, 'test', '--', file], { cwd: tree, env: { ...env, NODE_V8_COVERAGE: v8Dir }, ms: deadline - Date.now() });
      if (result.timedOut) left++;
      else {
        v8Dirs.set(file, v8Dir);
        if (result.code !== 0) baselineRed.push(file);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(WIDTH, files.length) }, worker));
  // Files finish in any order; attribution and the red list read in selection order.
  const ordered = new Map(files.filter((f) => v8Dirs.has(f)).map((f) => [f, v8Dirs.get(f)]));
  const { covered, total, files: lines, notMeasured } = diffCoverage({ cwd: tree, v8Dirs: ordered, base });
  return { covered, total, files: lines, notMeasured, baselineRed: files.filter((f) => baselineRed.includes(f)), selected: files.length, left };
}

const lastLine = (text) => text.trim().split('\n').at(-1)?.trim() ?? '';

/** The text `--out` holds above its last line. */
export function formatEvidence({ coverage, mutation }) {
  const lines = [];
  if (coverage.notRun) lines.push(`Diff coverage: not run (${coverage.notRun})`);
  else {
    lines.push(formatDiffCoverage(coverage));
    lines.push(`Selected test files: ${coverage.selected}`);
    if (coverage.baselineRed.length) lines.push(`Baseline-red test files: ${coverage.baselineRed.join(', ')}`);
    if (coverage.left) lines.push(`Coverage budget spent: ${coverage.left} of ${coverage.selected} test files not run`);
  }
  lines.push(mutation.notRun ? `Diff mutation: not run (${mutation.notRun})` : 'Diff mutation: run');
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
  try {
    const evidence = await runEvidence(opts);
    process.stdout.write(`${formatEvidence(evidence)}\n`);
    return 0;
  } catch (err) {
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
  }
}
