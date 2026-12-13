// code-review-overhaul: every reviewer preloads the one review contract, `skills/code-review`,
// and reports by its `## Report` rather than a format of its own (spec 7, 8; L1).
// S1 pins the TypeScript reviewer; later slices widen the set to every reviewer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { split, listOf } from '../measure-prompt.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The reviewer agents: every `agents/*-reviewer.md`, the silent-failure hunter, and the bug finder once it ships. */
export function reviewerAgents(root) {
  const extra = new Set(['silent-failure-hunter.md', 'bug-finder.md']);
  return fs.readdirSync(path.join(root, 'agents'))
    .filter((file) => file.endsWith('-reviewer.md') || extra.has(file))
    .map((file) => file.slice(0, -3))
    .sort();
}

const agent = (root, name) => split(fs.readFileSync(path.join(root, 'agents', `${name}.md`), 'utf8'));

/** The contract's `## ` headings, in order. */
const contractHeadings = (root) => split(fs.readFileSync(path.join(root, 'skills', 'code-review', 'SKILL.md'), 'utf8'))
  .body.split(/\r?\n/).filter((line) => line.startsWith('## ')).map((line) => line.slice(3).trim());

test('reviewerAgents finds the language reviewers and the silent-failure hunter, nothing else', () => {
  const names = reviewerAgents(ROOT);
  assert.ok(names.includes('typescript-reviewer'));
  assert.ok(names.includes('silent-failure-hunter'));
  assert.ok(names.every((name) => name.endsWith('-reviewer') || name === 'silent-failure-hunter' || name === 'bug-finder'), names.join(', '));
});

test('the TypeScript reviewer preloads the contract and carries no report format of its own (S1, spec 7, 8)', () => {
  assert.ok(reviewerAgents(ROOT).includes('typescript-reviewer'));
  const { front, body } = agent(ROOT, 'typescript-reviewer');
  assert.ok(listOf(front, 'skills').includes('code-review'), 'typescript-reviewer does not list code-review in skills:');
  assert.ok(!/^## Report format\s*$/m.test(body), 'typescript-reviewer still carries its own ## Report format');
});

test('the contract has the six sections the reviewers load, in order', () => {
  assert.deepEqual(contractHeadings(ROOT), ['What to flag', 'What not to flag', 'Rules to check', 'Spec', 'Report', 'Verify']);
});
