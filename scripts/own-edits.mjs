/**
 * Pilot's own edits to a tested commit (landing-fixes spec 10; L4, L5): what a landing changes after
 * its suite is green, the ADR number above all. They are made in a clean worktree at the tested
 * commit, never in the folder the tests ran in, so nothing the suite left there is read or pushed,
 * and the edited tree is refused on a problem the tested one did not have.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { checkIndex } from './adr-index.mjs';
import { lintGlossary } from './glossary.mjs';
import { generatedIndex } from './merge-generated.mjs';
import { git } from './pilot-branch.mjs';

/**
 * Makes `edits` on the commit `sha` of the repository `cwd` is in: each `(dir) => result` in order, in a
 * detached worktree at `sha`, each amending or replacing its HEAD. Answers `{ sha, results }`, the commit
 * they leave and what each answered. Throws what an edit throws, or `pilot's own edits broke a check:
 * <problem>`. The worktree is removed either way and `cwd` is never touched.
 */
export function ownEdits({ cwd, sha, edits }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-edits-'));
  try {
    git(cwd, 'worktree', 'add', '-q', '--detach', dir, sha);
    const before = ownChecks(dir, []);
    const results = edits.map((edit) => edit(dir));
    assertUnbroken(dir, before);
    return { sha: git(dir, 'rev-parse', 'HEAD'), results };
  } finally {
    removeWorktree(cwd, dir);
  }
}

/**
 * The quick checks' problems in the worktree `dir` that are not in `before`: the ADR index and every
 * ADR's front matter when the index is a generated one, and the glossary's lint. A glossary problem names its term only,
 * so a path that merely changed with the number is not a new one.
 */
export function ownChecks(dir, before) {
  const index = generatedIndex(dir);
  const glossary = path.join(dir, 'GLOSSARY.md');
  const problems = [
    ...(index === null ? [] : checkIndex(path.dirname(index.file)).problems),
    ...(fs.existsSync(glossary) ? lintGlossary(fs.readFileSync(glossary, 'utf8')).map(({ term }) => `GLOSSARY.md: ${term} names a path`) : []),
  ];
  return problems.filter((problem) => !before.includes(problem));
}

/** Throws on the first problem in `dir` that is not in `before`: for an edit that pushes something itself, too. */
export function assertUnbroken(dir, before) {
  const [problem] = ownChecks(dir, before);
  if (problem) throw new Error(`pilot's own edits broke a check: ${problem}`);
}

/**
 * Removes the worktree at `dir`, best effort: a Windows handle still open there must not replace the outcome.
 * `worktree prune` runs only when `worktree remove` failed (a locked tree, a handle), since a removal that
 * succeeded left no entry to prune. Answers whether `dir` is gone.
 */
export function removeWorktree(cwd, dir) {
  let removed = true;
  try {
    git(cwd, 'worktree', 'remove', '--force', dir);
  } catch {
    removed = false;
  }
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {}
  if (!removed) {
    try {
      git(cwd, 'worktree', 'prune');
    } catch {}
  }
  return !fs.existsSync(dir);
}
