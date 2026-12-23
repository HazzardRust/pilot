/**
 * `pilot self-right` (self-right spec 1; L1, L3, L4). `start` opens a right on a problem's text, and the deck's next tick
 * starts its agent. `work <op>` is the fixing agent's only way to run anything: each op is a fixed argv, no shell, in the
 * worktree of the running right it is called from, which the agent never names. No op pushes, lands or merges.
 * Exit 0 done, 1 refused or failed (the line says why), 2 usage.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { isRightBranch, noteRight, openRight, rightsOf } from '../deck/rights.mjs';
import { repoOf, sameRepo } from '../deck/runs.mjs';
import { PARENT_MARKERS } from '../deck/session.mjs';
import { installWithNpm } from './integrate.mjs';
import { firstLine, git, pilotBranch } from './pilot-branch.mjs';
import { remoteOf, runRef, runRemote } from './remotes.mjs';
import { testCli } from './test-cli.mjs';

const START_USAGE = 'usage: pilot self-right start --problem <file>';
const WORK_USAGE = 'usage: pilot self-right work diff | log [path] | test [file] | save "<message>" | done | stop "<why>"';
/** A test file `test <file>` runs by itself, with node's own runner. */
const NODE_TEST = /\.test\.[cm]?js$/;
/** How much of a red run's log is printed: the agent cannot read the log, which is outside its worktree. */
const LOG_LINES = 200;

class Refusal extends Error {}

/** The tip of `name` as its remote has it now; the local branch's where there is no remote. */
function tipOf(cwd, name, runs) {
  const remote = remoteOf(runs, name);
  if (remote !== null) git(cwd, 'fetch', '-q', remote, `+refs/heads/${name}:${runRef(remote, name)}`);
  return git(cwd, 'rev-parse', '--verify', `${runRef(remote, name)}^{commit}`);
}

/** The problem's text, or a refusal: a file that cannot be read is said, a blank or missing one is the usage alone. */
function problemText(file, err) {
  if (file === undefined) return '';
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch (error) {
    err(`pilot self-right: ${error.message}`);
    return '';
  }
}

function start(args, { cwd, out, err }) {
  const opts = {};
  for (let i = 0; i < args.length; i += 2) opts[args[i]] = args[i + 1];
  const { '--problem': file, '--branch': asked, ...extra } = opts;
  const text = problemText(file === undefined ? undefined : path.resolve(cwd, file), err);
  if (text === '' || Object.keys(extra).length > 0 || ('--branch' in opts && asked === undefined)) {
    err(START_USAGE);
    return 2;
  }
  const run = (argv) => git(cwd, ...argv);
  const repo = repoOf(git(cwd, 'rev-parse', '--show-toplevel'));
  if (repo === null) throw new Refusal(`${cwd} is not in a repository's checkout`);
  const branch = asked ?? pilotBranch(run);
  if (!isRightBranch(branch)) throw new Refusal(`${JSON.stringify(branch)} is neither the pilot branch nor a feat/<slug>`);
  const { id, refused } = openRight(path.resolve(repo), { kind: 'problem', branch, base: tipOf(cwd, branch, runRemote(run)), text });
  if (refused) throw new Refusal(refused);
  out(`self-right ${id} opened on ${branch}; the deck starts its agent within a minute`);
  return 0;
}

/** Start `file` with `args` in `cwd`, no shell, its output the caller's; its exit code, 1 when it could not start. */
function runInherited(file, args, { cwd }) {
  const child = spawnSync(file, args, { cwd, stdio: 'inherit', shell: false, windowsHide: true });
  if (child.error) throw new Refusal(`${file} could not run: ${child.error.message}`);
  return child.status ?? 1;
}

/** The repository's own tests on `cwd` since `base`, through the ledger; a red run's log is printed, its end only. */
function suiteOf(cwd, base, out) {
  if (fs.existsSync(path.join(cwd, 'package-lock.json')) && !fs.existsSync(path.join(cwd, 'node_modules'))) installWithNpm(cwd);
  let log;
  const status = testCli(['--as', 'self-right', '--since', base], {
    cwd,
    print: (line) => {
      log = /; log (.+)$/.exec(line)?.[1] ?? log;
      out(line);
    },
  });
  if (log !== undefined && fs.existsSync(log)) out(fs.readFileSync(log, 'utf8').split(/\r?\n/).slice(-LOG_LINES).join('\n'));
  return status;
}

/** `given` as a path inside `root`, or a refusal: never an option, never outside. */
function insidePath(root, given) {
  const relative = path.relative(root, path.resolve(root, given));
  if (relative.startsWith('-') || relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Refusal(`${given} is not a path inside ${root}`);
  }
  return relative;
}

/** The one word of text `op` takes. */
function textOf(op, args) {
  if (args.length !== 1 || args[0].trim() === '') throw new Refusal(`${op} takes one text in quotes`);
  return args[0].trim();
}

/** Each op, `(right, args, seams) => exit code`. `diff`, `log` and `test` change no event. */
const OPS = {
  diff({ worktree: cwd, cause }, args, { run }) {
    if (args.length) throw new Refusal('diff takes no arguments');
    return run('git', ['status', '--short'], { cwd }) || run('git', ['--no-pager', 'diff', '--no-ext-diff', '--no-textconv', cause.base], { cwd });
  },
  log({ worktree: cwd }, args, { run }) {
    if (args.length > 1) throw new Refusal('log takes one path at most');
    return run('git', ['--no-pager', '--literal-pathspecs', 'log', '--oneline', '-n', '20', '--', ...args.map((file) => insidePath(cwd, file))], { cwd });
  },
  test({ worktree: cwd, cause }, args, { run, suite }) {
    if (args.length > 1) throw new Refusal('test takes one file at most');
    if (args.length === 0) return suite(cwd, cause.base);
    const file = insidePath(cwd, args[0]);
    if (!NODE_TEST.test(file)) throw new Refusal(`${file} is no node test file; run test with no file`);
    return run(process.execPath, ['--test', file], { cwd });
  },
  save({ id, worktree: cwd }, args, { out }) {
    const message = textOf('save', args);
    // Every change in this worktree is this right's: it was made for it, and nothing else works in it.
    git(cwd, 'add', '-A');
    if (git(cwd, 'diff', '--cached', '--name-only') === '') throw new Refusal('nothing changed, so nothing saved');
    git(cwd, 'commit', '-q', '-m', message);
    const head = git(cwd, 'rev-parse', 'HEAD');
    noteRight(id, { type: 'saved', head });
    out(`saved ${head.slice(0, 7)}`);
    return 0;
  },
  done({ id, worktree: cwd, cause }, args, { out, suite }) {
    if (args.length) throw new Refusal('done takes no arguments');
    if (git(cwd, 'status', '--porcelain') !== '') throw new Refusal('unsaved changes; save them first');
    const head = git(cwd, 'rev-parse', 'HEAD');
    if (head === cause.base) throw new Refusal('no commit yet; save the fix first');
    // The ledger answers a tree it saw green, so this runs the tests only when `test` has not.
    if (suite(cwd, cause.base) !== 0) throw new Refusal('not done: the tests are not green');
    noteRight(id, { type: 'done', head });
    out(`done at ${head.slice(0, 7)}`);
    return 0;
  },
  stop({ id }, args, { out }) {
    noteRight(id, { type: 'stopped', why: textOf('stop', args) });
    out('stopped');
    return 0;
  },
};

/** Whether `dir` is `root` or under it. */
function within(root, dir) {
  const relative = path.relative(root, dir);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function work([op, ...args], seams) {
  const { cwd, err, homeOf } = seams;
  // The repository's tests are not the agent's session: pilot's own would read these as set for them, and never go green.
  for (const name of PARENT_MARKERS) delete process.env[name];
  const right = rightsOf().find(({ state, worktree }) => state === 'fixing' && within(worktree, cwd));
  if (!right) throw new Refusal(`${cwd} is not in a running self-right's worktree`);
  if (!Object.hasOwn(OPS, op ?? '')) {
    err(WORK_USAGE);
    return 2;
  }
  // A `.git` file the agent rewrote would run git on another repository, under that one's config.
  if (!sameRepo(homeOf(right.worktree), right.repo)) throw new Refusal(`${right.worktree} is no longer a worktree of ${right.repo}`);
  return OPS[op](right, args, seams);
}

/** `pilot self-right <start|work>`; the process start, the tests and the worktree's owner are seams for the tests. */
export function main([command, ...args], {
  cwd = process.cwd(),
  out = (line) => process.stdout.write(`${line}\n`),
  err = (line) => process.stderr.write(`${line}\n`),
  run = runInherited,
  suite = (dir, base) => suiteOf(dir, base, out),
  homeOf = repoOf,
} = {}) {
  try {
    if (command === 'start') return start(args, { cwd, out, err });
    if (command === 'work') return work(args, { cwd, out, err, run, suite, homeOf });
  } catch (error) {
    err(`pilot self-right: ${error instanceof Refusal ? error.message : firstLine(error)}`);
    return 1;
  }
  err(`${START_USAGE} [--branch <name>]\n${WORK_USAGE}`);
  return 2;
}
