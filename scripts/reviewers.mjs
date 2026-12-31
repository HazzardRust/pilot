/**
 * `pilot reviewers`: which reviewer a change gets for its language, and the rules folders that reviewer reads.
 * A new folder under `rules/` works by itself, through the `paths:` its files carry (ADR any-language-review).
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compileGlobs } from './audit-context.mjs';
import { listOf, split } from './measure-prompt.mjs';
import { git as gitAt } from './pilot-branch.mjs';
import { linesChanged } from './self-right-bar.mjs';

const RULES = fileURLToPath(new URL('../rules', import.meta.url));
const USAGE = 'usage: pilot reviewers [<file>... | --since <ref>]';

/** The six languages with a reviewer of their own, each with its rules folder; a tie on changed lines goes to the first. */
const DEDICATED = [
  { reviewer: 'pilot:typescript-reviewer', folder: 'typescript', files: /\.[cm]?[jt]s$/i },
  { reviewer: 'pilot:react-reviewer', folder: 'react', files: /\.[jt]sx$/i },
  { reviewer: 'pilot:python-reviewer', folder: 'python', files: /\.pyi?$/i },
  { reviewer: 'pilot:go-reviewer', folder: 'golang', files: /\.go$/i },
  { reviewer: 'pilot:rust-reviewer', folder: 'rust', files: /\.rs$/i },
  { reviewer: 'pilot:cpp-reviewer', folder: 'cpp', files: /\.(cc|cpp|cxx|h|hh|hpp)$|(^|\/)CMakeLists\.txt$/i },
];
const ANY_LANGUAGE = 'pilot:language-reviewer';
const DATABASE = 'pilot:database-reviewer';

const SQL = /\.sql$/i;
/** Documents, data and pictures: they never choose the reviewer of a change that also holds code. */
const DATA = /\.(md|mdx|txt|rst|adoc|pdf|csv|tsv|json|json5|jsonl|ya?ml|toml|xml|plist|ini|neon|dist|enc|lock|sum|mod|sln|slnx|[cf]sproj|props|targets|png|jpe?g|gif|webp|avif|ico|icns|bmp|svg)$/i;

/** Each folder under `rulesDir` with its patterns that name a file; `**` at the end names only a directory. */
function foldersIn(rulesDir) {
  return readdirSync(rulesDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => {
    const files = readdirSync(join(rulesDir, name)).filter((file) => file.endsWith('.md'));
    const globs = files.flatMap((file) => listOf(split(readFileSync(join(rulesDir, name, file), 'utf8')).front, 'paths'))
      .map((glob) => glob.replace(/^["']|["']$/g, '')).filter((glob) => !/(^|\/)\*+$/.test(glob));
    const { regexes } = compileGlobs([...new Set(globs)]);
    if (regexes.length === 0) throw new Error(`${join(rulesDir, name)}: no file pattern leads to it; add \`paths:\` to its files`);
    return { name, regexes };
  });
}

/** Each rules folder and the reviewer that is given it. Throws, naming a folder no file pattern leads to. */
export const pairs = (rulesDir = RULES) => foldersIn(rulesDir).map(({ name: folder }) => (
  { folder, reviewer: DEDICATED.find((one) => one.folder === folder)?.reviewer ?? ANY_LANGUAGE }));

/**
 * The one reviewer for `files`: the one most changed lines belong to. `rules` names the folders it is given besides its
 * own language's, `noRules` the files no folder covers; none for the database reviewer, which needs no folder.
 */
export function reviewFor(files, rulesDir = RULES) {
  const folders = foldersIn(rulesDir);
  const isData = ({ path }) => !DEDICATED.some((one) => one.files.test(path)) && (SQL.test(path) || DATA.test(path));
  const code = files.filter((file) => !isData(file));
  const owned = (code.length > 0 ? code : files).map(({ path, lines }) => {
    const own = DEDICATED.find((one) => one.files.test(path));
    const names = own ? [own.folder] : folders.filter(({ regexes }) => regexes.some((glob) => glob.test(path))).map(({ name }) => name);
    return { path, lines: Number.isNaN(lines) ? 0 : lines, reviewer: own?.reviewer ?? ANY_LANGUAGE, names };
  });
  const linesOf = (reviewer) => owned.filter((file) => file.reviewer === reviewer).reduce((sum, { lines }) => sum + lines, 0);
  const inOrder = [...DEDICATED.map((one) => one.reviewer), ANY_LANGUAGE].filter((reviewer) => owned.some((file) => file.reviewer === reviewer));
  const most = Math.max(...inOrder.map(linesOf));
  const sqlOnly = code.length === 0 && files.some(({ path }) => SQL.test(path));
  const reviewer = sqlOnly ? DATABASE : inOrder.find((one) => linesOf(one) === most);
  const own = DEDICATED.find((one) => one.reviewer === reviewer)?.folder;
  return {
    reviewer,
    rules: [...new Set(owned.flatMap(({ names }) => names))].filter((name) => name !== own).sort(),
    noRules: sqlOnly ? [] : owned.filter(({ names }) => names.length === 0).map(({ path }) => path),
  };
}

/** The files changed since the merge base with `ref`; throws in words when `ref` is no commit or nothing changed. */
function changedSince(git, ref) {
  let base;
  try {
    if (ref.startsWith('-')) throw new Error('an option');
    base = git('merge-base', git('rev-parse', '--verify', '-q', `${ref}^{commit}`).trim(), 'HEAD').trim();
  } catch {
    throw new Error(`${ref} is not a commit this branch shares history with; fetch, or correct the name`);
  }
  const files = linesChanged(git, base, 'HEAD');
  if (files.length === 0) throw new Error(`nothing changed since ${ref}; commit, or name another commit`);
  return files;
}

/** 0 printed, 1 nothing changed or an unknown ref, 2 usage. */
export async function main(argv, { cwd = process.cwd(), say = (text) => process.stdout.write(text), complain = (text) => process.stderr.write(text) } = {}) {
  const since = argv[0] === '--since';
  if (since ? argv.length !== 2 : argv.some((arg) => arg.startsWith('-'))) {
    complain(`pilot reviewers: ${USAGE}\n`);
    return 2;
  }
  try {
    if (argv.length === 0) {
      const scope = (reviewer) => (reviewer === ANY_LANGUAGE ? ', for files no dedicated reviewer owns' : '');
      say(pairs().map(({ folder, reviewer }) => `${folder}: ${reviewer}${scope(reviewer)}\n`).join(''));
      return 0;
    }
    const files = since
      ? changedSince((...args) => gitAt(cwd, ...args), argv[1])
      : argv.map((path) => ({ path: path.replaceAll('\\', '/'), lines: 1 }));
    const { reviewer, rules, noRules } = reviewFor(files);
    say([
      `reviewer: ${reviewer}`,
      ...rules.map((name) => `rules: ${join(RULES, name).replaceAll('\\', '/')}`),
      // These lines go into a reviewer's brief, so a newline in a file name must not start one of its own.
      ...noRules.map((path) => `no rules: ${/\p{Cc}/u.test(path) ? JSON.stringify(path) : path}`),
    ].map((line) => `${line}\n`).join(''));
    return 0;
  } catch (err) {
    complain(`pilot reviewers: ${String(err.stderr || err.message).trim().split('\n')[0]}\n`);
    return 1;
  }
}
