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

/**
 * The reviewer agents: every `agents/*-reviewer.md`, the silent-failure hunter, and the bug finder once it ships.
 * The sweep reviewer is not one: it answers in its packet's JSON schema, which the sweep's merge reads
 * (cloudflare-security-audit S3).
 */
function reviewerAgents(root) {
  const extra = new Set(['silent-failure-hunter.md', 'bug-finder.md']);
  return fs.readdirSync(path.join(root, 'agents'))
    .filter((file) => (file.endsWith('-reviewer.md') && file !== 'sweep-reviewer.md') || extra.has(file))
    .map((file) => file.slice(0, -3))
    .sort();
}

const agent = (root, name) => split(fs.readFileSync(path.join(root, 'agents', `${name}.md`), 'utf8'));

/** A skill's `## ` headings, in order. */
const headings = (root, skill) => split(fs.readFileSync(path.join(root, 'skills', skill, 'SKILL.md'), 'utf8'))
  .body.split(/\r?\n/).filter((line) => line.startsWith('## ')).map((line) => line.slice(3).trim());

// Plugin-qualified (S12): a bare `code-review` resolves to Claude Code's built-in skill of that name.
const CONTRACT = 'pilot:code-review';

test('every reviewer preloads the contract (S2, spec 7)', () => {
  const names = reviewerAgents(ROOT);
  assert.ok(names.length >= 9, `only ${names.length} reviewers found: ${names.join(', ')}`);
  const missing = names.filter((name) => !listOf(agent(ROOT, name).front, 'skills').includes(CONTRACT));
  assert.deepEqual(missing, [], `these reviewers do not list ${CONTRACT} in skills: ${missing.join(', ')}`);
});

test('the bug finder is a crew reviewer: 10 of 10 on the contract (S4, spec 7, 12)', () => {
  const names = reviewerAgents(ROOT);
  assert.ok(names.includes('bug-finder'), names.join(', '));
  const onContract = names.filter((name) => listOf(agent(ROOT, name).front, 'skills').includes(CONTRACT));
  assert.equal(`${onContract.length} of ${names.length}`, '10 of 10');
  assert.deepEqual(listOf(agent(ROOT, 'bug-finder').front, 'model'), ['opus']);
});

test('no reviewer keeps its own report format (S2, spec 8)', () => {
  const own = reviewerAgents(ROOT).filter((name) => /^## Report format\s*$/m.test(agent(ROOT, name).body));
  assert.deepEqual(own, [], `these reviewers still carry their own ## Report format: ${own.join(', ')}`);
});

test('every agent preloads its skills plugin-qualified, so no built-in or user skill shadows them (S12)', () => {
  const bare = fs.readdirSync(path.join(ROOT, 'agents')).filter((file) => file.endsWith('.md'))
    .flatMap((file) => listOf(agent(ROOT, file.slice(0, -3)).front, 'skills').filter((name) => !name.startsWith('pilot:'))
      .map((name) => `${file}: ${name}`));
  assert.deepEqual(bare, []);
});

test('the security reviewer preloads the precedents (S5, spec 13)', () => {
  assert.ok(listOf(agent(ROOT, 'security-reviewer').front, 'skills').includes('pilot:security-precedents'));
  assert.deepEqual(headings(ROOT, 'security-precedents'), ['Hard exclusions', 'Precedents']);
});

test('the contract has the six sections the reviewers load, in order', () => {
  assert.deepEqual(headings(ROOT, 'code-review'), ['What to flag', 'What not to flag', 'Rules to check', 'Spec', 'Report', 'Verify']);
});
