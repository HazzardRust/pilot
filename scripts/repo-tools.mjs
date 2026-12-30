/**
 * A repository's tools (repo-tools spec 1; L1-L3): the one place that says how it installs, how it tests, how it runs one
 * test file, which files are tests and which lock files count. Each answer is a `pilot.*` setting of the repository's
 * own `.git/config`, else a fixed text picked by the root's lock file or project file, else a refusal naming the
 * setting. A tracked file only picks: none of its words enters a command. Nothing is started here but git.
 *
 * An answer is `{ command, from }`, a refusal `{ missing }`, its one line.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { FULL_SHA } from '../deck/host-github.mjs';
import { isWindows } from '../hooks/lib/platform.js';

/** Each manager's commands: `scriptless` is `install` with the packages' own scripts off. */
const NPM = { install: 'npm ci', scriptless: 'npm ci --ignore-scripts', test: 'npm test', run: 'npm run', words: ' -- ' };
const PNPM = { install: 'pnpm install --frozen-lockfile', scriptless: 'pnpm install --frozen-lockfile --ignore-scripts', test: 'pnpm test', run: 'pnpm run', words: ' ' };
const YARN = { install: 'yarn install --frozen-lockfile', scriptless: 'yarn install --frozen-lockfile --ignore-scripts', test: 'yarn test', run: 'yarn run', words: ' ' };
/** Yarn 2 and later, told by its lock file's `__metadata:`. */
const NEW_YARN = { ...YARN, install: 'yarn install --immutable', scriptless: 'yarn install --immutable --mode=skip-build' };
/** `bun test` is Bun's own runner, never the `test` script. */
const BUN = { install: 'bun install --frozen-lockfile', scriptless: 'bun install --frozen-lockfile --ignore-scripts', test: 'bun run test', run: 'bun run', words: ' ' };

/** Each lock file's manager, the first one present winning when `packageManager` names none of those present (A7). */
const MANAGERS = new Map([
  ['pnpm-lock.yaml', PNPM],
  ['yarn.lock', YARN],
  ['bun.lock', BUN],
  ['bun.lockb', BUN],
  ['npm-shrinkwrap.json', NPM],
  ['package-lock.json', NPM],
]);
const NAMED = { npm: NPM, pnpm: PNPM, yarn: YARN, bun: BUN };

/** The lock files that count, by their names at the root. */
export const LOCK_FILES = Object.freeze([...MANAGERS.keys()]);

/** The script a selection runs through: it takes `--since=<sha>` (A3). */
const SINCE_SCRIPT = 'pilot:test-since';
/** The `test` script `npm init` writes, which always fails. */
const STARTER = /no test specified.*exit 1/s;
/** The project files that name their own test command when nothing else does (A2). */
const PROJECT_TESTS = [['Cargo.toml', 'cargo test'], ['go.mod', 'go test ./...']];

/** A test file by its directory, or by a code file's name: an `api.spec.yaml` is no test. */
const TEST_FILE = /(^|\/)(tests?|__tests__)\/|[._-](test|spec)\.([cm]?[jt]sx?|py|go|rb|rs|cc|cpp|java|kt|swift|dart)$|(^|\/)test_[^/]*\.py$/;

/** Whether `file`, a path as git names it, is a test. */
export const isTestFile = (file) => TEST_FILE.test(file);

/** A file name that means itself inside double quotes in both `sh` and `cmd`, and is no option. */
const PLAIN_NAME = /^(?!-)[\p{L}\p{M}\p{N} ._/()[\]@+,=~#-]+$/u;

/**
 * A setting's text as this system starts it: `cmd` takes no `./`, so there a command's `./gradlew` reads `.\gradlew`, at
 * the start and after `&` or `|`, never inside quotes, which another shell may read. `pilot tools` prints it unspelled:
 * Git Bash takes no `.\`, and PowerShell takes `./`.
 */
const spelled = (text) =>
  isWindows() ? text.replace(/"[^"]*"|((?:^|[&|])\s*)(\.\/[^\s"&|]*)/g, (all, before, program) => (program ? before + program.replaceAll('/', '\\') : all)) : text;

const refusal = (what, setting, extra = '') => ({ missing: `pilot does not know how to ${what} here${extra}; set git config ${setting} "<command>"` });

const isText = (value) => typeof value === 'string' && value.trim() !== '';

/** The tools `read` shows: `has(name)` and `text(name)` for a file at the root, null when there is none, `settings()` for what git printed for `SETTINGS`, null for none, asked once. `spell` writes a setting's text for the shell that starts it. */
function toolsFrom({ has, text, settings, spell = spelled }) {
  let set;
  const settingOf = (key) => {
    // Each entry is `key\nvalue`, or the key alone where the file gives it no value; of a key set twice the last wins, as git has it.
    set ??= new Map((settings() ?? '').split('\0').map((entry) => {
      const [name, ...value] = entry.split('\n');
      return [name, value.join('\n')];
    }));
    const value = set.get(key)?.trim();
    return value ? { command: spell(value), from: key } : null;
  };

  /** package.json as an object; null when there is none, undefined when it cannot be read as one. */
  const manifestOf = () => {
    const written = text('package.json');
    if (written === null) return null;
    try {
      const value = JSON.parse(written.replace(/^\uFEFF/, ''));
      return value && typeof value === 'object' ? value : undefined;
    } catch {
      return undefined;
    }
  };

  /** `{ manager, lock }`: the lock file that decides, and its manager; npm's where there is none. */
  const managerOf = (manifest) => {
    const present = LOCK_FILES.filter(has);
    const named = NAMED[/^(npm|pnpm|yarn|bun)(?=@|$)/.exec(manifest?.packageManager)?.[0]];
    const lock = present.find((name) => MANAGERS.get(name) === named) ?? present[0];
    return { manager: MANAGERS.get(lock) ?? NPM, lock };
  };

  const scriptOf = (manifest, name) => (isText(manifest?.scripts?.[name]) ? manifest.scripts[name] : null);
  const testScriptOf = (manifest) => {
    const script = scriptOf(manifest, 'test');
    return script !== null && !STARTER.test(script);
  };
  const UNREADABLE = ': package.json is not readable JSON';

  const installOf = () => {
    const own = settingOf('pilot.install');
    if (own) return own;
    const manifest = manifestOf();
    if (manifest === null) return null;
    const { manager, lock } = managerOf(manifest);
    const { install, scriptless } = lock === 'yarn.lock' && text(lock)?.includes('__metadata:') ? NEW_YARN : manager;
    if (lock) return { command: install, scriptless, from: lock };
    if (manifest === undefined) return refusal('install', 'pilot.install', UNREADABLE);
    const needs = ['dependencies', 'devDependencies', 'optionalDependencies'].some((key) => Object.keys(manifest[key] ?? {}).length > 0);
    return needs ? refusal('install', 'pilot.install', ': package.json has dependencies and no lock file, so commit one') : null;
  };

  return {
    /** The install, null when there is nothing to install; a manager's has `scriptless` too, a `pilot.install` runs only as it is written. */
    get install() {
      return installOf();
    },

    /** Whether to install now: `changed`, the paths a merge staged, holds a lock file, or nothing shows an install ran (A8). */
    installDue(changed = []) {
      if (installOf() === null) return false;
      return !has('package.json') || !has('node_modules') || changed.some((file) => LOCK_FILES.includes(file));
    },

    /**
     * The test command with its `full` form, the one that runs every test. Given `since`, a full sha, a repository whose
     * package.json has the `pilot:test-since` script gets that selection; `pilot.test` always runs in full.
     */
    test({ since } = {}) {
      if (since !== undefined && !FULL_SHA.test(since)) throw new Error(`since is not a full sha: ${JSON.stringify(since)}`);
      const whole = (answer) => ({ ...answer, full: answer.command, selected: false });
      const own = settingOf('pilot.test');
      if (own) return whole(own);
      const manifest = manifestOf();
      if (manifest === undefined) return refusal('test', 'pilot.test', UNREADABLE);
      const { manager } = managerOf(manifest);
      const project = PROJECT_TESTS.find(([file]) => has(file));
      const full = testScriptOf(manifest) ? { command: manager.test, from: 'package.json' } : project && { command: project[1], from: project[0] };
      if (!full) return refusal('test', 'pilot.test');
      if (since === undefined || scriptOf(manifest, SINCE_SCRIPT) === null) return whole(full);
      return { command: `${manager.run} ${SINCE_SCRIPT}${manager.words}--since=${since}`, from: 'package.json', full: full.command, selected: true };
    },

    /** The command that runs the one test file `file`, a path from the root. Throws on a name a shell could read as more than a name. */
    testFile(file) {
      const name = isWindows() ? String(file).replaceAll('\\', '/') : String(file);
      if (!PLAIN_NAME.test(name)) throw new Error(`pilot will not put the file name ${JSON.stringify(file)} in a command; rename the file`);
      const own = settingOf('pilot.test-file');
      if (own) return { ...own, command: `${own.command} "${name}"` };
      const manifest = manifestOf();
      if (!testScriptOf(manifest)) return refusal('run one test file', 'pilot.test-file', manifest === undefined ? UNREADABLE : '');
      const { manager } = managerOf(manifest);
      return { command: `${manager.test}${manager.words}"${name}"`, from: 'package.json' };
    },
  };
}

/** The three settings, from the repository's own `.git/config` alone: no include, no environment and no other file names a command. */
const SETTINGS = ['config', '--local', '--no-includes', '-z', '--get-regexp', '^pilot\\.(install|test|test-file)$'];

/** The tools of the repository in `cwd`: its files as they are at each question, its settings as they were at the first, `asWritten` for a reader who picks the shell. */
export function toolsIn(cwd, env = process.env, { asWritten = false } = {}) {
  return toolsFrom({
    ...(asWritten && { spell: (value) => value }),
    has: (name) => fs.existsSync(path.join(cwd, name)),
    text(name) {
      try {
        return fs.readFileSync(path.join(cwd, name), 'utf8');
      } catch (err) {
        return err.code === 'ENOENT' ? null : ''; // there, and unreadable
      }
    },
    settings() {
      const read = spawnSync('git', SETTINGS, { cwd, env, encoding: 'utf8', windowsHide: true });
      return read.status === 0 ? read.stdout : null;
    },
  });
}

/** The tools of the commit `sha`: its files, never the folder's, and the repository's settings. `out` runs git there: its stdout, null when it failed. */
export function toolsAt(out, sha) {
  let names;
  const has = (name) => (names ??= new Set((out(['ls-tree', '--name-only', '--full-tree', sha]) ?? '').split('\n'))).has(name);
  return toolsFrom({
    has,
    text: (name) => (has(name) ? out(['cat-file', 'blob', `${sha}:${name}`]) ?? '' : null),
    settings: () => out(SETTINGS),
  });
}
