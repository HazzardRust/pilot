/**
 * The bar of a self-right (self-right spec 8, A4; E5, E6): how large a fix may be and what it may never touch, read from
 * two commits and never from the agent that wrote them.
 */

import { posix } from 'node:path';

import { FULL_TRIGGERS } from './select-tests.mjs';

/** The one place the numbers live: changed lines and files outside tests, and changed lines inside them. */
export const BAR = Object.freeze({ lines: 100, files: 5, testLines: 200 });

/** What judges, tests or lands a fix and what that imports, beside `FULL_TRIGGERS`: a fix that edits its own judge is no small fix (L3). */
const JUDGES = new Set([
  ...FULL_TRIGGERS,
  'bin/pilot.mjs',
  ...['adr-allocate', 'adr-index', 'branches', 'checks', 'git-view', 'glossary', 'install-packages', 'integrate', 'limited-run', 'merge-generated', 'own-edits', 'personal', 'pilot-branch', 'plan-home', 'release', 'remotes', 'run-names', 'sync', 'test-cli', 'test-ledger', 'trailers', 'worktrees'].map((name) => `scripts/${name}.mjs`),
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
  /(^|\/)\.(mcp\.json|gitattributes)$/,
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
const DIFF = ['diff-tree', '-r', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none'];

/** The change's entries that are a link or a submodule on either side: added, changed, removed, or swapped with a file. */
const CHANGED_LINK = /:(?:1[26]0000 \d+|\d+ 1[26]0000) \S+ \S+ \w\0([^\0]+)/;

/**
 * Every link `commit` tracks to a relative path, as `{ from, to }`, both from the root; `to` is '' for the root, and null
 * for a target with a `..` after a name: the system follows that name first, and it may be a link.
 */
function linksOf(git, commit) {
  return git('ls-tree', '-r', '-z', '--full-tree', commit).split('\0').flatMap((row) => {
    const [, blob, from] = /^120000 blob (\w+)\t(.+)$/s.exec(row) ?? [];
    if (blob === undefined) return [];
    const target = git('cat-file', 'blob', blob);
    if (posix.isAbsolute(target)) return [];
    if (target.replace(/^(\.\.?(\/+|$))*/, '').split('/').includes('..')) return [{ from, to: null }];
    return [{ from, to: posix.join(posix.dirname(from), target).replace(/^\.?\/?$|\/$/, '') }];
  });
}

/** Where a count of names stops: links to the root multiply them. */
const MAX_NAMES = 1000;

/**
 * The other names `path` has through `links`, each link taken once in a chain, so a loop ends; at most `MAX_NAMES`.
 * Known limit: a target that leaves the repository and comes back through its folder's name, or an absolute one, is not matched.
 */
function namesOf(path, links, names = []) {
  for (const link of links) {
    if (names.length === MAX_NAMES) break;
    if (link.to !== '' && !`${path}/`.toLowerCase().startsWith(`${link.to}/`.toLowerCase())) continue;
    const name = posix.join(link.from, path.slice(link.to.length));
    names.push(name);
    namesOf(name, links.filter((other) => other !== link), names);
  }
  return names;
}

/** Each path the change from `base` to `head` touches, `{ path, lines, test }`; `lines` is NaN for a file git calls binary. */
export const linesChanged = (git, base, head) =>
  git(...DIFF, '--numstat', base, head).split('\0').filter(Boolean).map((row) => {
    const [, added, removed, path] = /^(\d+|-)\t(\d+|-)\t(.+)$/s.exec(row);
    return { path, lines: Number(added) + Number(removed), test: TEST_FILE.test(path) };
  });

/** Whether the change from `base` to `head` is inside the bar; `why` says what is past it. `git` is git in its repository, argv only. */
export function barOf(git, base, head) {
  const changes = linesChanged(git, base, head);
  const over = (why) => ({ ok: false, why: `over the bar: ${why}` });
  const held = changes.find(({ path }) => isProtected(path));
  if (held) return over(`${held.path} is protected`);
  const odd = changes.find(({ path }) => /[^\x20-\x7e]/.test(path));
  if (odd) return over(`${JSON.stringify(odd.path)} has a character outside plain ASCII, so it may read as another name`);
  const short = changes.find(({ path }) => /~\d/.test(path));
  if (short) return over(`${short.path} may be a Windows short name of another file`);
  // A link gives a file a second name, which may be a protected one. The links are the base's: a fix cannot drop one to hide.
  const link = CHANGED_LINK.exec(git(...DIFF, '--raw', base, head));
  if (link) return over(`${link[1]} is a link or a submodule, and a fix may not add, change or remove one`);
  const links = linksOf(git, base);
  const lost = links.find(({ to }) => to === null);
  if (lost) return over(`the link ${lost.from} goes back through a folder, so what it reaches is not known`);
  for (const { path } of changes) {
    const names = namesOf(path, links);
    const name = names.find(isProtected);
    if (name) return over(`${path} is protected, as a link makes it ${name}`);
    if (names.length === MAX_NAMES) return over(`${path} has too many names through links to check`);
  }
  const uncounted = changes.find(({ lines }) => Number.isNaN(lines));
  if (uncounted) return over(`${uncounted.path} is binary, so its lines cannot be counted`);
  const code = changes.filter(({ test }) => !test);
  const linesOf = (some) => some.reduce((sum, { lines }) => sum + lines, 0);
  const [lines, testLines] = [linesOf(code), linesOf(changes.filter(({ test }) => test))];
  if (lines > BAR.lines) return over(`${lines} of ${BAR.lines} lines`);
  if (code.length > BAR.files) return over(`${code.length} of ${BAR.files} files`);
  if (testLines > BAR.testLines) return over(`${testLines} of ${BAR.testLines} test lines`);
  return { ok: true };
}
