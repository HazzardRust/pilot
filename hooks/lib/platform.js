/**
 * The platform seam (mac-linux L1): the one place the package reads
 * `process.platform`, CommonJS so the hooks and the ESM deck both load it.
 *
 * `hostPlatform` reads `process.platform` on every call rather than once at load
 * (L2), so a test that stubs it, or passes `platform`, is answered as asked.
 *
 * `pathKey` is the one spelling of "the same directory" (L3): the canonical
 * path `fs.realpathSync.native` gives when the path exists, so `/tmp/x` and
 * `/private/tmp/x` on macOS, or a junction and its target on Windows, are one
 * key; `path.resolve` when it does not, or cannot be read. Case folds on win32
 * only: APFS is case-insensitive by default but not always, and a fold that is
 * wrong merges two repositories, which is worse than splitting one.
 */

'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

/** The host's platform, read on each call (L2). */
function hostPlatform() {
  return process.platform;
}

/** Whether `platform`, the host's by default, is Windows. */
function isWindows(platform = hostPlatform()) {
  return platform === 'win32';
}

/** Two leading separators: a UNC or device path on Windows, never touched (see `addDeck`). */
const NETWORK = /^[\\/]{2}/;

/** Successful realpaths, so a filter over a large deck pays the ~190 us syscall once per path. A link retargeted mid-process keeps its old key; repository paths are not expected to change that way. */
const REAL = new Map();
const REAL_MAX = 1024;

/** `fs.realpathSync.native`, remembered on success only; a missing path is asked again. */
function cachedRealpath(resolved) {
  if (REAL.has(resolved)) return REAL.get(resolved);
  const real = fs.realpathSync.native(resolved);
  if (REAL.size >= REAL_MAX) REAL.clear();
  REAL.set(resolved, real);
  return real;
}

/** The key two paths share exactly when they name one directory (L3). */
function pathKey(p, opts = {}) {
  const platform = opts.platform || hostPlatform();
  const realpath = opts.realpath || cachedRealpath;
  const resolved = path.resolve(p);
  let key = resolved;
  // Opening a UNC path makes Windows reach the host over SMB, which can send NTLM
  // credentials to it and stall the caller, so it keys by its spelling. A mapped
  // drive letter is spelled locally and is still opened, as addDeck's stat opens it.
  if (!(isWindows(platform) && NETWORK.test(p))) {
    try {
      key = realpath(resolved);
    } catch {
      // Missing, or unreadable: a key is never refused, so it falls back to the spelling.
    }
  }
  return isWindows(platform) ? key.toLowerCase() : key;
}

/** The pids under `pid` in `table`, deepest first; `seen` stops a ppid cycle. */
const descendants = (table, pid, seen = new Set([pid])) =>
  table.filter((p) => p.ppid === pid && !seen.has(p.pid) && seen.add(p.pid)).flatMap((child) => [...descendants(table, child.pid, seen), child.pid]);

/**
 * Kill `pid` and everything it started (L4): `taskkill /T /F` on win32; off it, SIGKILL to the
 * process group `pid` leads when `group`, else to its descendants in `table` deepest first and
 * then `pid`. A pid already gone (ESRCH, or a taskkill failure after which `pid` is gone) is not
 * an error; any other error, EPERM among them, is thrown once the rest of the tree has been tried.
 */
function killTree(pid, opts = {}) {
  // 0 would signal the caller's own group, 1 is init, and -1 is every process it may signal.
  if (!Number.isInteger(pid) || pid < 2) throw new RangeError(`killTree: not a pid: ${pid}`);
  const platform = opts.platform || hostPlatform();
  if (isWindows(platform)) {
    const exec = opts.exec || execFileSync;
    try {
      return void exec('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'pipe', windowsHide: true, timeout: 10000 });
    } catch (err) {
      // taskkill exits 128 both for a pid that is gone and for one it was denied, so ask the pid.
      try {
        (opts.signal || process.kill)(pid, 0);
      } catch (probe) {
        if (probe?.code === 'ESRCH') return;
      }
      throw err;
    }
  }
  const signal = opts.signal || process.kill;
  let failure;
  // A table row that is not a pid to kill (not an integer, or init and below) is skipped, never signalled.
  const tree = descendants(opts.table || [], pid).filter((p) => Number.isInteger(p) && p >= 2);
  for (const target of opts.group ? [-pid] : [...tree, pid]) {
    try {
      signal(target, 'SIGKILL');
    } catch (err) {
      if (err?.code !== 'ESRCH') failure ??= err;
    }
  }
  if (failure) throw failure;
}

/** How long the whole search for what a start left may take, all its passes together. */
const SWEEP_MS = 30000;

/**
 * One pass over Git Bash's own process list, $1 the mark and $2 a second safely before its start. Each program whose
 * environment holds exactly that entry has its /proc folder printed and is ended with its tree right after that read. A
 * grep per program, since it dies on a Windows program whose environment sits in a block of memory larger than Git Bash
 * can copy (seen: grep's `cmalloc would have returned NULL`), and must not hide the rest.
 * The pass fails, never "none left", when it cannot read its own environment or that of a program still there (an empty
 * one is a read that failed), unless that program is not the start's: it ran before the start did, or the program that
 * started it still runs and holds no mark.
 */
const SWEEP = [
  '/usr/bin/grep -qzxF PILOT_SWEEP=1 "/proc/$$/environ" || exit 3',
  'for dir in /proc/[0-9]*; do win=; read -r win < "$dir/winpid"',
  '  said=$(/usr/bin/grep -qzxF -- "$1" "$dir/environ" 2>&1); case $?$said in',
  '    0) echo "$dir"; "$SYSTEMROOT/System32/taskkill.exe" /PID "$win" /T /F > /dev/null ;;',
  '    1) IFS= read -r -n1 said < "$dir/environ" && continue ;;&',
  '    *) born=$(/usr/bin/stat -c %W "$dir"); [ -e "$dir" ] || continue',
  '      [ "$born" -gt 0 ] && [ "$born" -lt "$2" ] && continue',
  '      read -r up < "$dir/ppid"; /usr/bin/grep -qz . "/proc/$up/environ" && { /usr/bin/grep -qzxF -- "$1" "/proc/$up/environ"; [ $? = 1 ]; } || { echo "$dir: $said" >&2; unread=1; } ;;',
  '  esac',
  'done; [ -z "$unread" ] || exit 4',
].join('\n');

/** Every Git Bash the `claude` under `env` may have used: the one it is told of, the usual folder, the one beside `git`. */
function gitBashes(env) {
  const git = onSearchPath('git.exe', env, 'win32');
  const files = [env.CLAUDE_CODE_GIT_BASH_PATH, env.ProgramFiles && path.join(env.ProgramFiles, 'Git', 'bin', 'bash.exe'), git && path.join(git, '..', '..', 'bin', 'bash.exe')];
  return [...new Set(files.filter((file) => file && path.isAbsolute(file) && runnable(file, true)))];
}

/**
 * End a start whole: `killTree`, then on win32 what that cannot reach. Git Bash starts a program from a copy of itself
 * that then exits, so the program's Windows parent is dead and `taskkill /T` never finds it. `mark`, a `NAME=value`
 * unique to this start and set in its environment, is the proof a program is this start's. Returns only once a pass
 * finds none left; throws when one stays or the list cannot be read for 30 s, or there is no Git Bash to read it with.
 * Tried and not reached: a program run with a cleaned environment (`env -i`), and a Windows one that outlives the
 * Windows program that started it (`cmd /c start /b`), which Git Bash does not list.
 */
function killStart(pid, mark, opts = {}) {
  killTree(pid, opts);
  if (!isWindows(opts.platform)) return;
  const { env = process.env, exec = execFileSync, now = Date.now, pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500), startedAt = 0 } = opts;
  const bashes = gitBashes(env);
  if (bashes.length === 0) throw new Error('Git Bash was not found, so what the start left cannot be looked for');
  const { [mark.split('=')[0]]: _, ...clean } = env;
  const options = { env: { ...clean, PILOT_SWEEP: '1', MSYS2_ARG_CONV_EXCL: '*' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  const until = now() + SWEEP_MS;
  let left;
  let failure;
  do {
    const timeout = until - now();
    if (timeout <= 0) throw failure ?? new Error(`still running after ${SWEEP_MS / 1000} s: ${left}`);
    try {
      left = bashes.map((bash) => exec(bash, ['-c', SWEEP, 'sweep', mark, String(Math.floor(startedAt / 1000) - 2)], { ...options, timeout, windowsHide: true })).join('').trim();
      failure = undefined;
    } catch (err) {
      failure ??= err; // the first since a good read: the last may only be the time running out
      left = 'unread';
      pause();
    }
  } while (left);
}

/** Whether `file` is a regular file (through a symlink) and, off win32, one this process may execute. */
function runnable(file, win) {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (!win) fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false; // missing, a PATH entry that is a file, unreadable, or not executable: not this entry
  }
}

/**
 * `name` as an absolute path off an absolute entry of `env`'s PATH, null when none has it (spec 9).
 * A relative entry (`.`, `bin`, an empty one) resolves against the repository a session starts
 * in, so it is never walked, and the bare name is never the answer. On win32 an entry may be
 * quoted and the PATH key spelled in any case; off it the hit must also be executable, as the
 * shell's own lookup requires. `searchPathOnly` strips this process's PATH on Windows only.
 */
function onSearchPath(name, env = process.env, platform = hostPlatform()) {
  const win = isWindows(platform);
  const flavour = win ? path.win32 : path.posix;
  const key = (win && Object.keys(env).find((k) => k.toLowerCase() === 'path')) || 'PATH';
  for (const dir of String(env[key] ?? '').split(flavour.delimiter)) {
    const bare = win ? dir.replace(/^"(.*)"$/, '$1') : dir;
    if (!flavour.isAbsolute(bare)) continue;
    const file = win ? path.join(bare, name) : path.posix.join(bare, name);
    if (runnable(file, win)) return file;
  }
  return null;
}

/**
 * The `claude` a session starts, absolute or null (spec 9): `claude.exe` on win32, because ConPTY
 * resolves a name only with its extension, `claude` elsewhere. A caller never falls back to the
 * bare name, which the unstripped environment could find in the repository.
 */
function claudeBin(env = process.env, platform = hostPlatform()) {
  return onSearchPath(isWindows(platform) ? 'claude.exe' : 'claude', env, platform);
}

module.exports = { claudeBin, gitBashes, hostPlatform, isWindows, killStart, killTree, onSearchPath, pathKey, runnable };
