/**
 * `pilot lander <gate2> <op>` (standing-lander S3, spec 8, L10, A3): the standing lander's only way to run git in a
 * landing's kept worktree. The dir is the one the deck stored on the gate2 (`landing.conflict.dir`), accepted only
 * while `keptWorktree` still finds it a linked worktree of the gate2's repository; the model never names it. Each op is
 * a fixed argv, started with no shell; `add` takes paths inside that dir only, `show` one revision, and `prune` the
 * slug of the run record that names the gate2's ticket, so it removes only that run's worktrees (A3). No other verb
 * runs, push least of all. `gate` installs the kept worktree's packages first, as a landing does (`installPackages`, the
 * one start through a shell). Exit 0 done, 1 refused or the command failed (the line says why), 2 deck or id error.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KIND_GATE2 } from '../deck/items.mjs';
import { keptWorktree } from '../deck/landing-replies.mjs';
import { isSlug } from '../deck/runs.mjs';
import { readDeck, readOnlyStore } from '../deck/store-core.mjs';
import { recordForTicket } from '../deck/store-runs.mjs';
import { installPackages } from './install-packages.mjs';
import { toolsIn } from './repo-tools.mjs';

const USAGE = 'usage: pilot lander <gate2> status | diff | log | show [rev] | add <path>... | commit | gate | prune';
const PILOT_BIN = fileURLToPath(new URL('../bin/pilot.mjs', import.meta.url));
/** An item id as the deck mints it. */
const ITEM_ID = /^itm_[0-9a-f]{12}$/;
/** A revision `show` takes: a name, `~`/`^` steps, a `:path`, never an option. */
const REV = /^[A-Za-z0-9_][A-Za-z0-9._/~^@{}:-]*$/;

/** The ops on the kept worktree, each its fixed argv; `args` is what argv may add, already checked. */
const GIT_OPS = {
  status: () => ['status'],
  diff: () => ['diff', '--no-ext-diff', '--no-textconv'],
  log: () => ['log', '--oneline', '-n', '20'],
  show: ([rev = 'HEAD']) => ['show', '--no-ext-diff', '--no-textconv', '--end-of-options', rev],
  // Literal pathspecs: no `:(top)`, `:!` or glob stages more than the file named.
  add: (paths) => ['--literal-pathspecs', 'add', '--', ...paths],
  commit: () => ['commit', '--no-edit'],
};
const OPS = [...Object.keys(GIT_OPS), 'gate', 'prune'];

class Refusal extends Error {}

/** `args` for `op`, or a refusal: no op takes what it does not list, and no path leaves `dir`. */
function checkedArgs(op, args, dir) {
  if (op === 'show') {
    if (args.length > 1 || (args.length === 1 && !REV.test(args[0]))) throw new Refusal(`show takes one revision, not ${JSON.stringify(args.join(' '))}`);
    return args;
  }
  if (op !== 'add') {
    if (args.length) throw new Refusal(`${op} takes no arguments, not ${JSON.stringify(args.join(' '))}`);
    return args;
  }
  if (!args.length) throw new Refusal('add takes at least one path inside the kept worktree');
  return args.map((given) => {
    const relative = path.relative(dir, path.resolve(dir, given));
    const outside = given.startsWith('-') || relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
    if (outside) throw new Refusal(`${given} is not a path inside ${dir}; nothing staged`);
    return relative;
  });
}

/** The gate2 `id` as the deck holds it, read without writing the store; undefined when it holds none. */
function deckGate2(id) {
  readOnlyStore();
  return readDeck().items.find((item) => item?.id === id && item.kind === KIND_GATE2);
}

/** The slug of the newest run record naming the gate2's ticket in its repository, or undefined. */
function deckSlug(gate2) {
  return recordForTicket(gate2.repo, gate2.ticket, readDeck()).record?.slug;
}

/**
 * The caller's git variables that pick another repository, index or object store, swap or inject config (a config
 * file can carry `core.hooksPath` or `core.fsmonitor`), move git's own helpers, or start an external diff. Identity
 * passes through: `GIT_AUTHOR_*`, `GIT_COMMITTER_*`, and `HOME`'s `~/.gitconfig`, so a commit keeps its author.
 */
const STEERING = /^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|PREFIX|CEILING_DIRECTORIES|DISCOVERY_ACROSS_FILESYSTEM|EXTERNAL_DIFF|EXEC_PATH|CONFIG_GLOBAL|CONFIG_SYSTEM|CONFIG_NOSYSTEM|CONFIG_PARAMETERS|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+)$/i;
/** The env without `STEERING`, so git works on `cwd` alone. */
const gitless = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !STEERING.test(name)));

/** Start `file` with `args` in `cwd` under `env`, no shell, its output the caller's; its exit code, 1 with the reason when it could not start or was killed. */
function runInherited(file, args, { cwd, env }, err) {
  const child = spawnSync(file, args, { cwd, env, stdio: 'inherit', shell: false, windowsHide: true });
  const why = child.error?.message ?? (child.signal ? `killed by ${child.signal}` : undefined);
  if (why) err(`pilot lander: ${file} ${why}`);
  return why ? 1 : child.status;
}

/** The command for a non-git op, from the deck's gate2 alone. */
function otherCommand(op, gate2, dir, slugOf) {
  if (op === 'gate') return { file: process.execPath, args: [PILOT_BIN, 'test', '--as', 'lander', '--since', 'HEAD^1'], cwd: dir };
  let slug;
  try {
    slug = slugOf(gate2);
  } catch (error) {
    throw new Refusal(`${gate2.id}'s run could not be read (${error?.message ?? error}); nothing pruned`);
  }
  if (!isSlug(slug)) throw new Refusal(`no run record names ${gate2.ticket}, ${gate2.id}'s ticket, so there is no run of its own to prune`);
  return { file: process.execPath, args: [PILOT_BIN, 'worktrees', 'prune', '--run', slug, '--repo', gate2.repo], cwd: gate2.repo };
}

/** `pilot lander <gate2> <op> [args]`; the deck read, the slug, the env, the install and the process start are seams for the tests. */
export function main(argv, { gate2: readGate2 = deckGate2, slugOf = deckSlug, run = runInherited, install = installPackages, env = process.env, err =(line) => process.stderr.write(`${line}\n`) } = {}) {
  const [id, op, ...args] = argv;
  if (!ITEM_ID.test(String(id ?? ''))) {
    err(`pilot lander: ${JSON.stringify(id ?? '')} is not a gate2 id\n${USAGE}`);
    return 2;
  }
  let gate2;
  try {
    gate2 = readGate2(id);
  } catch (error) {
    err(`pilot lander: the deck could not be read (${error?.message ?? error})`);
    return 2;
  }
  if (!gate2 || typeof gate2.repo !== 'string') {
    err(`pilot lander: the deck holds no gate2 ${id}`);
    return 2;
  }
  try {
    if (!OPS.includes(op)) throw new Refusal(`${JSON.stringify(op ?? '')} is not a lander op\n${USAGE}`);
    let command;
    if (op === 'prune') {
      if (args.length) throw new Refusal(`prune takes no arguments: it prunes ${id}'s own run, not ${JSON.stringify(args.join(' '))}`);
      command = otherCommand(op, gate2, undefined, slugOf);
    } else {
      const dir = keptWorktree(gate2.landing?.conflict?.dir, gate2);
      if (dir === undefined) throw new Refusal(`${id} keeps no landing worktree the deck can vouch for; nothing run`);
      const checked = checkedArgs(op, args, dir);
      // No pager: a lander has no terminal, and `core.pager` is one more command git would start.
      command = GIT_OPS[op] ? { file: 'git', args: ['--no-pager', ...GIT_OPS[op](checked)], cwd: dir } : otherCommand(op, gate2, dir, slugOf);
    }
    const childEnv = gitless(env);
    // Every time, as a landing does: the merge may have moved the lock file under packages already there (A5).
    if (op === 'gate' && toolsIn(command.cwd, childEnv).install !== null) {
      try {
        install(command.cwd, { env: childEnv });
      } catch (error) {
        err(`pilot lander: the install failed (${error.message})`);
        return 1;
      }
    }
    const code = run(command.file, command.args, { cwd: command.cwd, env: childEnv }, err);
    if (code !== 0) {
      err(`pilot lander: ${op} exited ${code}`);
      return 1;
    }
    return 0;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    err(`pilot lander: refused: ${error.message}`);
    return 1;
  }
}
