/**
 * The bar of a self-right (self-right spec 8, A4; E5, E6): how large a fix may be and what it may never touch, read from
 * two commits and never from the agent that wrote them.
 */

import { FULL_TRIGGERS } from './select-tests.mjs';

/** The one place the numbers live: changed lines and files outside tests, and changed lines inside them. */
export const BAR = Object.freeze({ lines: 100, files: 5, testLines: 200 });

/** What judges, tests or lands a fix and what that imports, beside `FULL_TRIGGERS`: a fix that edits its own judge is no small fix (L3). */
const JUDGES = new Set([
  ...FULL_TRIGGERS,
  'bin/pilot.mjs',
  ...['adr-allocate', 'branches', 'checks', 'fix-proof', 'git-view', 'install-packages', 'integrate', 'merge-generated', 'pilot-branch', 'release', 'remotes', 'run-names', 'sync', 'test-cli', 'test-ledger', 'trailers', 'worktrees'].map((name) => `scripts/${name}.mjs`),
  // What `gate.mjs` imports, and the checks CI runs beside it.
  ...['check-provenance', 'check-references', 'check-syntax', 'ledgers', 'rune-pin', 'rune-target', 'test-cost', 'vocabulary'].map((name) => `scripts/${name}.mjs`),
  ...['gc', 'headless-start', 'host', 'host-github', 'host-gitlab', 'procs', 'runs', 'session', 'store-dir', 'store-landers'].map((name) => `deck/${name}.mjs`),
]);

/** The protected paths of §4 by shape, lower case. `hooks/` and the agents' instructions are the root's: a `src/hooks/` is an app's own code. */
const PROTECTED = [
  /^\.github\//,
  /^\.gitlab-ci\.yml$/,
  /^hooks\//,
  /(^|\/)\.claude(-plugin)?\//,
  /(^|\/)(agents|claude(\.local)?)\.md$/,
  /^(agents|commands|skills|rules)\/.*\.md$/,
  /(^|\/)settings[^/]*\.json$/,
  /(^|\/)\.mcp\.json$/,
  /(^|\/)migrations?\//,
  /^(deck|scripts)\/(test\/)?(land|right|self-right)[^/]*$/,
];

/** Whether a fix may not touch `path`, given as git names it. Case is ignored, as Windows and macOS ignore it. */
export function isProtected(path) {
  const name = path.toLowerCase();
  return JUDGES.has(name) || PROTECTED.some((shape) => shape.test(name));
}

/** A test file by its directory, or by a code file's name: an `api.spec.yaml` is no test. */
const TEST_FILE = /(^|\/)(tests?|__tests__)\/|[._-](test|spec)\.([cm]?[jt]sx?|py|go|rb|rs|cc|cpp|java|kt|swift|dart)$|(^|\/)test_[^/]*\.py$/;

/**
 * Every line and file counted: a rename is a removal and an addition, so its old path is seen, and a `.gitmodules` the
 * fix wrote hides no change. A file git calls binary, by its bytes or by an attribute the fix wrote, has `-` for lines.
 */
const COUNT = ['diff-tree', '-r', '-z', '--numstat', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none'];

/** Whether the change from `base` to `head` is inside the bar; `why` says what is past it. `git` is git in its repository, argv only. */
export function barOf(git, base, head) {
  const changes = git(...COUNT, base, head).split('\0').filter(Boolean).map((row) => {
    const [, added, removed, path] = /^(\d+|-)\t(\d+|-)\t(.+)$/s.exec(row);
    return { path, lines: Number(added) + Number(removed) };
  });
  const over = (why) => ({ ok: false, why: `over the bar: ${why}` });
  const held = changes.find(({ path }) => isProtected(path));
  if (held) return over(`${held.path} is protected`);
  const uncounted = changes.find(({ lines }) => Number.isNaN(lines));
  if (uncounted) return over(`${uncounted.path} is binary, so its lines cannot be counted`);
  const isTest = ({ path }) => TEST_FILE.test(path);
  const code = changes.filter((change) => !isTest(change));
  const linesOf = (some) => some.reduce((sum, { lines }) => sum + lines, 0);
  const [lines, testLines] = [linesOf(code), linesOf(changes.filter(isTest))];
  if (lines > BAR.lines) return over(`${lines} of ${BAR.lines} lines`);
  if (code.length > BAR.files) return over(`${code.length} of ${BAR.files} files`);
  if (testLines > BAR.testLines) return over(`${testLines} of ${BAR.testLines} test lines`);
  return { ok: true };
}
