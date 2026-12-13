// code-review-overhaul: every reviewer preloads the one review contract, `skills/code-review`,
// and reports by its `## Report` rather than a format of its own (spec 7, 8; L1).
// S1 pinned the TypeScript reviewer; S2 widens the pins to every reviewer.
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

/** A skill's `## ` headings, in order. */
const headings = (root, skill) => split(fs.readFileSync(path.join(root, 'skills', skill, 'SKILL.md'), 'utf8'))
  .body.split(/\r?\n/).filter((line) => line.startsWith('## ')).map((line) => line.slice(3).trim());
const contractHeadings = (root) => headings(root, 'code-review');

test('reviewerAgents finds the language reviewers and the silent-failure hunter, nothing else', () => {
  const names = reviewerAgents(ROOT);
  assert.ok(names.includes('typescript-reviewer'));
  assert.ok(names.includes('silent-failure-hunter'));
  assert.ok(names.every((name) => name.endsWith('-reviewer') || name === 'silent-failure-hunter' || name === 'bug-finder'), names.join(', '));
});

test('every reviewer preloads the contract (S2, spec 7)', () => {
  const names = reviewerAgents(ROOT);
  assert.ok(names.length >= 9, `only ${names.length} reviewers found: ${names.join(', ')}`);
  const missing = names.filter((name) => !listOf(agent(ROOT, name).front, 'skills').includes('code-review'));
  assert.deepEqual(missing, [], `these reviewers do not list code-review in skills: ${missing.join(', ')}`);
});

test('the bug finder is a crew reviewer: 10 of 10 on the contract (S4, spec 7, 12)', () => {
  const names = reviewerAgents(ROOT);
  assert.ok(names.includes('bug-finder'), names.join(', '));
  const onContract = names.filter((name) => listOf(agent(ROOT, name).front, 'skills').includes('code-review'));
  assert.equal(`${onContract.length} of ${names.length}`, '10 of 10');
  assert.deepEqual(listOf(agent(ROOT, 'bug-finder').front, 'model'), ['opus']);
});

test('no reviewer keeps its own report format (S2, spec 8)', () => {
  const own = reviewerAgents(ROOT).filter((name) => /^## Report format\s*$/m.test(agent(ROOT, name).body));
  assert.deepEqual(own, [], `these reviewers still carry their own ## Report format: ${own.join(', ')}`);
});

test('the security reviewer preloads the precedents (S5, spec 13)', () => {
  assert.ok(listOf(agent(ROOT, 'security-reviewer').front, 'skills').includes('security-precedents'));
  assert.deepEqual(headings(ROOT, 'security-precedents'), ['Hard exclusions', 'Precedents']);
});

test('the contract has the six sections the reviewers load, in order', () => {
  assert.deepEqual(contractHeadings(ROOT), ['What to flag', 'What not to flag', 'Rules to check', 'Spec', 'Report', 'Verify']);
});
