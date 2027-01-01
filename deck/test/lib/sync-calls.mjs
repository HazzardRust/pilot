/**
 * The deck's child-process calls (deck-never-blocks S6, spec 2; L14, A3): a synchronous one on the daemon's main thread
 * holds every page until its child exits, and any other until the system has started it, seconds for a program Windows
 * has yet to scan (usage-limit-wait spec 15). `syncCallsIn` reads both kinds off a module graph; the recorder
 * at the foot, loaded into a daemon with `--import`, writes down each call of either kind, on which thread, and
 * `recordedOnMain` reads that back.
 */

import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread } from 'node:worker_threads';

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), '..', '..', '..');
const SYNC = ['execFileSync', 'execSync', 'spawnSync'];
/** The calls that wait for the start alone. */
const STARTS = ['spawn', 'execFile', 'exec', 'fork'];
/** The variable that names the recorder's file; without it, importing this module patches nothing. */
export const RECORD_TO = 'PILOT_SYNC_CALLS';

/**
 * The calls main may make: `fn` is who may ask, `site` the function of `file` that holds the call. Each is measured
 * under 100 ms and never on a timer (A3); the ms are architecture.md's findings.
 */
export const ON_MAIN = [
  { file: 'scripts/bypass.mjs', fn: 'isBypassed', site: 'git', why: 'a Start press, only when a repository is opted in: 56-60 ms' },
  { file: 'deck/rune-bin.mjs', fn: 'smartAppControl', site: 'defaultRun', why: 'opening the window when a run registers: 27-38 ms' },
];

/** Calls the daemon's modules hold and its main thread never makes: an off-main job's, or the CLI's. The driven test proves it. */
export const IMPORTED_ONLY = [
  // Run by `offMain`, on a worker thread.
  { file: 'deck/procs.mjs', fn: 'defaultRun' },
  { file: 'deck/process-facts.mjs', fn: 'defaultRun' },
  { file: 'deck/landing.mjs', fn: 'gitIn' },
  { file: 'deck/media-attach.mjs', fn: 'worktreesOf' },
  { file: 'deck/gate2-evidence.mjs', fn: 'featureChangedNames' },
  { file: 'deck/gc.mjs', fn: 'stopper' },
  { file: 'hooks/lib/platform.js', fn: 'killStart' },
  { file: 'hooks/lib/platform.js', fn: 'killTree' },
  { file: 'scripts/pilot-branch.mjs', fn: 'gitRaw' },
  { file: 'scripts/pilot-branch.mjs', fn: 'gitUnder' },
  { file: 'scripts/pilot-branch.mjs', fn: 'holds' },
  { file: 'scripts/plan-home.mjs', fn: 'git' },
  { file: 'scripts/test-ledger.mjs', fn: 'gitIn' },
  { file: 'scripts/test-ledger.mjs', fn: 'headOf' },
  { file: 'scripts/worktrees.mjs', fn: 'git' },
  // The CLI's and the hooks', in modules the daemon takes something else from.
  { file: 'bin/launcher.mjs', fn: 'pluginRoot' },
  { file: 'deck/gc.mjs', fn: 'deckPidNow' },
  { file: 'deck/host-github.mjs', fn: 'ghRun' },
  { file: 'deck/host-gitlab.mjs', fn: 'glabRun' },
  { file: 'deck/tickets.mjs', fn: 'gitIn' },
  { file: 'hooks/push-check.js', fn: 'pushCheckGap' },
  { file: 'hooks/push-check.js', fn: 'refusal' },
  { file: 'hooks/shell-write-guard.js', fn: 'isTracked' },
  { file: 'scripts/limited-run.mjs', fn: 'limitedRun' },
  { file: 'scripts/limited-run.mjs', fn: 'runner' }, // its own process, which `limitedRun` starts
  { file: 'scripts/merge-generated.mjs', fn: 'mergeResolved' },
  { file: 'scripts/repo-tools.mjs', fn: 'toolsIn' },
  { file: 'scripts/select-tests.mjs', fn: 'gitIn' },
  { file: 'scripts/test-ledger.mjs', fn: 'worktreeTree' },
  { file: 'scripts/worktree-remove.mjs', fn: 'git' },
];

/** `file` from the checkout's root with forward slashes; a file outside it by its whole path. */
function named(file) {
  const rel = path.relative(ROOT, file);
  return (rel.startsWith('..') || path.isAbsolute(rel) ? file : rel).replaceAll('\\', '/');
}

/** `file`'s lines, each whole-line comment blanked, so prose that names a call is none. A trailing one stays: it can only add a site. */
function codeLines(file) {
  let inBlock = false;
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((line) => {
    let code = line;
    if (!inBlock && /^\s*\/\//.test(code)) return '';
    if (!inBlock && /^\s*\/\*/.test(code)) inBlock = true;
    if (inBlock) {
      const end = code.indexOf('*/');
      if (end < 0) return '';
      inBlock = false;
      code = code.slice(end + 2);
    }
    return code;
  });
}

const DECLARED = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([\w$]+)/;

/** The top-level declaration that line `at` (from 0) of `lines` stands in, or `(module)` for a statement of its own. */
function enclosing(lines, at) {
  for (let k = at; k >= 0; k -= 1) {
    const declared = DECLARED.exec(lines[k])?.[1];
    if (declared) return declared;
    if (/^[\w$[(]/.test(lines[k])) return '(module)';
  }
  return '(module)';
}

/** An import that only names the calls; one that renames a call stays, and reads as a site, since its new name is not searched for. */
const PLAIN_IMPORT = /^(?:import\s[^;'"]*from\s*|(?:const|let|var)\s[^;'"]*require\(\s*)['"](?:node:)?child_process['"]\)?;?/gm;
const RENAMES = new RegExp(`\\b(?:${[...SYNC, ...STARTS].join('|')})\\s*(?:as\\b|:)`);
const blankImports = (text) => text.replace(PLAIN_IMPORT, (found) => (RENAMES.test(found) ? found : found.replace(/[^\n]/g, ' ')));

/** What a file takes from `child_process`: the clause between its keyword and the module's name. */
const TAKEN = /^\s*(?:import|export|const|let|var)\s([^;'"]*?)(?:\bfrom|=\s*(?:await\s+import|require)\s*\()\s*['"](?:node:)?child_process['"]/gm;

/**
 * What finds a call in `code`, a file's text with its imports. A start's name is a common word (`/x/.exec(line)`, a
 * `spawn` handed in), so one counts only where the file takes it from `child_process`, by name or on the module object.
 */
function callsOf(code) {
  const clauses = [...code.matchAll(TAKEN)].map(([, clause]) => clause);
  const objects = clauses.flatMap((clause) => /^(?:\*\s*as\s+)?([\w$]+)/.exec(clause.trim())?.[1] ?? []);
  const starts = STARTS.filter((name) => objects.length > 0 || clauses.some((clause) => new RegExp(`\\b${name}\\b`).test(clause)));
  const on = ["child_process['\"]\\s*\\)+", ...objects.map((name) => `(?<![\\w$.])${name.replaceAll('$', '\\$')}`)].join('|');
  const bare = starts.length > 0 ? `|(?<![\\w$.'"])(?:${starts.join('|')})\\b` : '';
  return new RegExp(`\\b(?:${SYNC.join('|')})\\b|(?<=(?:${on})\\s*\\??\\.\\s*)(?:${STARTS.join('|')})\\b${bare}`, 'g');
}

/** A relative module a static import, a re-export, a literal `import()` or a `require()` names. */
const RELATIVE = /(?:\b(?:from|import|require)|\))\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]+)\1/g;

/** Every place a module reachable from `entry` starts a child process, waited for or not, or hands the function on as a value. */
export function syncCallsIn(entry) {
  const todo = [path.resolve(entry)];
  const seen = new Set(todo);
  const sites = [];
  for (const file of todo) {
    if (file.endsWith('.json')) continue;
    const code = codeLines(file).join('\n');
    const calls = callsOf(code);
    const text = blankImports(code);
    const lines = text.split('\n');
    lines.forEach((line, at) => {
      for (const [call] of line.matchAll(calls)) sites.push({ file: named(file), fn: enclosing(lines, at), call });
    });
    for (const [, , specifier] of text.matchAll(RELATIVE)) {
      const next = path.resolve(path.dirname(file), specifier);
      if (!seen.has(next)) seen.add(next);
      else continue;
      todo.push(next);
    }
  }
  return sites;
}

/** Whether `list` holds the call `file` and `fn` name; an `ON_MAIN` entry only through the function that may ask. */
export const isListed = (list, { file, fn }) => list.some((entry) => entry.file === file && entry.fn === fn);

const linesOf = new Map();
/** Where a recorded frame stands, named as `syncCallsIn` names a site. */
function placeOf({ file, line }) {
  if (!linesOf.has(file)) linesOf.set(file, codeLines(file));
  return { file: named(file), fn: enclosing(linesOf.get(file), line - 1) };
}

/** The calls recorded in the file `run` on one thread, each by its place, or by the `ON_MAIN` function that asked for it. */
function recordedOn(run, onMain) {
  if (!fs.existsSync(run)) return [];
  const calls = fs.readFileSync(run, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((call) => call.main === onMain);
  return calls.map(({ frames, ms }) => {
    const places = frames.map(placeOf);
    const site = places[0] ?? { file: '(unknown)', fn: '(unknown)' };
    const allowed = ON_MAIN.find((entry) => entry.file === site.file && entry.site === site.fn && isListed(places, entry));
    return { file: site.file, fn: allowed?.fn ?? site.fn, ms, by: places.slice(1).map((place) => `${place.file} ${place.fn}`) };
  });
}

/** What the process that wrote `run` started on its main thread: `{ file, fn, ms, by }[]`, `by` its callers, nearest first. */
export const recordedOnMain = (run) => recordedOn(run, true);
/** The same, made off main. */
export const recordedOffMain = (run) => recordedOn(run, false);

/** The frames of this call outside Node and this file, nearest first. */
function framesNow() {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 60;
  const { stack } = new Error();
  Error.stackTraceLimit = limit;
  const frames = [];
  for (const line of stack.split('\n').slice(1)) {
    const at = /(?:\(|at (?:async )?)((?:file:\/\/|\/|[A-Za-z]:[\\/]).*):(\d+):\d+\)?$/.exec(line);
    if (!at) continue;
    const file = at[1].startsWith('file:') ? fileURLToPath(at[1]) : at[1];
    if (file !== SELF) frames.push({ file, line: Number(at[2]) });
  }
  return frames;
}

/** Patches every call in this thread to append each one made to `run`; ES imports of them see the patch too. */
function record(run) {
  for (const name of [...SYNC, ...STARTS]) {
    const real = cp[name];
    const recorded = function (...args) {
      const frames = framesNow();
      const started = performance.now();
      try {
        return real.apply(this, args);
      } finally {
        fs.appendFileSync(run, `${JSON.stringify({ main: isMainThread, ms: Math.round(performance.now() - started), frames })}\n`);
      }
    };
    // With what the real one carries, `util.promisify`'s own form of `execFile` and `exec` among it.
    cp[name] = Object.defineProperties(recorded, Object.getOwnPropertyDescriptors(real));
  }
  syncBuiltinESMExports();
}

const DAEMON = path.join(ROOT, 'deck', 'daemon.mjs');

/** Holds each timer `daemon.mjs` starts through its `timed('<name>', …)`, by that name, so a test need not wait a day for one. */
function holdTimers() {
  const source = fs.readFileSync(DAEMON, 'utf8').split(/\r?\n/);
  const held = new Map();
  for (const schedule of ['setTimeout', 'setInterval']) {
    const real = globalThis[schedule];
    globalThis[schedule] = function (fn, ...rest) {
      const from = framesNow().filter((frame) => frame.file === DAEMON).map((frame) => /timed\('([\w-]+)'/.exec(source[frame.line - 1])?.[1]).find(Boolean);
      if (from) held.set(from, fn);
      return real.call(this, fn, ...rest);
    };
  }
  return held;
}

/** One tick of the idle check and one of the keep-awake facts, which only the user's own deck runs, on 4321. */
async function usersDeckTimers() {
  const { awakeFacts, holdUsersDeckIdle } = await import(pathToFileURL(DAEMON).href);
  awakeFacts();
  await new Promise((resolve) => {
    // Asked at the start, at the tick, and once more when the process list is in: idle from the tick on.
    let asked = 0;
    const now = () => {
      asked += 1;
      if (asked === 3) resolve(stop());
      return asked === 1 ? 0 : 24 * 60 * 60 * 1000;
    };
    const stop = holdUsersDeckIdle({ on() {} }, () => {}, { now, intervalMs: 10 });
  });
}

if (process.env[RECORD_TO]) {
  record(process.env[RECORD_TO]);
  if (isMainThread && process.send) {
    const held = holdTimers();
    /** Runs every timer once, one after another, and answers their names. */
    process.on('message', async () => {
      const ran = [];
      for (const [name, tick] of [...held, ['idle, awake', usersDeckTimers]]) {
        await tick();
        ran.push(name);
      }
      process.send({ ran });
    });
  }
}
