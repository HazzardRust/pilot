/**
 * `pilot self-right` (self-right spec 1; L1, L3, L4). `start` opens a right on a problem's text, and the deck's next tick
 * starts its agent. `work <op>` is the fixing agent's only way to run anything: each op is a fixed argv, no shell, or the
 * repository's own test command (`repo-tools.mjs`), which takes one, in the
 * worktree of the running right it is called from, which the agent never names. `review <op>` is the same for the second
 * reader, of a fix that is done (spec 10). No op pushes, lands or merges.
 * Exit 0 done, 1 refused or failed (the line says why), 2 usage.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { isRightBranch, noteRight, openRight, rightsOf } from '../deck/rights.mjs';
import { repoOf, sameRepo } from '../deck/runs.mjs';
import { PARENT_MARKERS } from '../deck/session.mjs';
import { installPackages } from './install-packages.mjs';
import { firstLine, git, pilotBranch } from './pilot-branch.mjs';
import { tipOf } from './remotes.mjs';
import { isTestFile, toolsIn } from './repo-tools.mjs';
import { barOf } from './self-right-bar.mjs';
import { testCli } from './test-cli.mjs';

const START_USAGE = 'usage: pilot self-right start --problem <file>';
const WORK_USAGE = 'usage: pilot self-right work diff | log [path] | test [file] | save "<message>" | done | stop "<why>"';
const REVIEW_USAGE = 'usage: pilot self-right review diff | show <path> | pass | refuse "<why>"';
/** How much of a red run's log is printed: the agent cannot read the log, which is outside its worktree. */
const LOG_LINES = 200;

class Refusal extends Error {}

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
  const { id, refused } = openRight(path.resolve(repo), { kind: 'problem', branch, base: tipOf(run, branch), text });
  if (refused) throw new Refusal(refused);
  out(`self-right ${id} opened on ${branch}; the deck starts its agent within a minute`);
  return 0;
}

/** Start `file` with `args` in `cwd`, no shell unless asked, its output the caller's; its exit code, 1 when it could not start. */
function runInherited(file, args, { cwd, shell = false }) {
  const child = spawnSync(file, args, { cwd, stdio: 'inherit', shell, windowsHide: true });
  if (child.error) throw new Refusal(`${file} could not run: ${child.error.message}`);
  return child.status ?? 1;
}

/** The repository's own tests on `cwd` since `base`, through the ledger; a red run's log is printed, its end only. */
function suiteOf(cwd, base, out) {
  if (toolsIn(cwd).installDue()) installPackages(cwd);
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

/** Each op of the fixing agent, `(right, args, seams) => exit code`. `diff`, `log` and `test` change no event. */
const WORK_OPS = {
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
    const file = insidePath(cwd, args[0]).replaceAll(path.sep, '/');
    if (!isTestFile(file)) throw new Refusal(`${file} is no test file; run test with no file`);
    const tools = toolsIn(cwd);
    const { command, missing } = tools.testFile(file);
    if (missing) throw new Refusal(missing);
    if (tools.installDue()) installPackages(cwd);
    return run(command, [], { cwd, shell: true });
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
    const bar = barOf((...argv) => git(cwd, ...argv), cause.base, head);
    if (!bar.ok) {
      noteRight(id, { type: 'over', why: bar.why });
      throw new Refusal(bar.why);
    }
    // The ledger answers a tree it saw green, so this runs the tests only when `test` has not.
    if (suite(cwd, cause.base) !== 0) throw new Refusal('not done: the tests are not green');
    // A `save` beside this one may have moved it: the reader's tree is made at the head noted here, and would drop that commit.
    if (git(cwd, 'rev-parse', 'HEAD') !== head) throw new Refusal('not done: a commit was saved during the tests; run done again');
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

/** Each op of the second reader, on the commits alone: no message of the fixer's, and nothing it left in the worktree. */
const REVIEW_OPS = {
  diff({ worktree: cwd, cause, head }, args, { run }) {
    if (args.length) throw new Refusal('diff takes no arguments');
    return run('git', ['--no-pager', 'diff', '--no-ext-diff', '--no-textconv', '--text', '--ignore-submodules=none', cause.base, head], { cwd });
  },
  show({ worktree: cwd, cause }, args, { run }) {
    if (args.length !== 1) throw new Refusal('show takes one path');
    const file = insidePath(cwd, args[0]).replaceAll(path.sep, '/');
    return run('git', ['--no-pager', 'show', '--no-textconv', `${cause.base}:${file}`], { cwd });
  },
  pass({ id, head }, args, { out }) {
    if (args.length) throw new Refusal('pass takes no arguments');
    noteRight(id, { type: 'passed', head });
    out(`passed ${head.slice(0, 7)}`);
    return 0;
  },
  refuse({ id }, args, { out }) {
    noteRight(id, { type: 'refused', why: textOf('refuse', args) });
    out('refused');
    return 0;
  },
};

/** Each agent's ops, and the state its right is in while they run. */
const AGENTS = {
  work: { state: 'fixing', ops: WORK_OPS, usage: WORK_USAGE },
  review: { state: 'reading', ops: REVIEW_OPS, usage: REVIEW_USAGE },
};

/** Whether `dir` is `root` or under it. */
function within(root, dir) {
  const relative = path.relative(root, dir);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** One op of `command`'s agent, on the right whose worktree `cwd` is in and whose turn it is. */
function runOp(command, [op, ...args], seams) {
  const { cwd, err, homeOf } = seams;
  // The repository's tests are not the agent's session: pilot's own would read these as set for them, and never go green.
  for (const name of [...PARENT_MARKERS, 'PILOT_USAGE_FILE']) delete process.env[name];
  const { state: turn, ops, usage } = AGENTS[command];
  const right = rightsOf().find(({ state, worktree }) => state === turn && within(worktree, cwd));
  if (!right) throw new Refusal(`${cwd} is not in a running self-right's worktree, or it is not ${command}'s turn there`);
  if (!Object.hasOwn(ops, op ?? '')) {
    err(usage);
    return 2;
  }
  // A `.git` file the agent rewrote would run git on another repository, under that one's config.
  if (!sameRepo(homeOf(right.worktree), right.repo)) throw new Refusal(`${right.worktree} is no longer a worktree of ${right.repo}`);
  return ops[op](right, args, seams);
}

/** `pilot self-right <start|work|review>`; the process start, the tests and the worktree's owner are seams for the tests. */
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
    if (Object.hasOwn(AGENTS, command ?? '')) return runOp(command, args, { cwd, out, err, run, suite, homeOf });
  } catch (error) {
    err(`pilot self-right: ${error instanceof Refusal ? error.message : firstLine(error)}`);
    return 1;
  }
  err(`${START_USAGE} [--branch <name>]\n${WORK_USAGE}\n${REVIEW_USAGE}`);
  return 2;
}
