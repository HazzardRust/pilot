// pr-overview S1: the overview's parse, its rules and the built line (pure functions, no host, no git).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { builtLine, crewRoles, overviewBlock, overviewOf, overviewProblems as allProblems, PLAIN_MAX_CHARS, plainProblems, whatChangesOf } from '../pr-overview.mjs';

// The token and length pins below speak of the other rules; the label rule has its own test.
const overviewProblems = (text, roles) => allProblems(text, roles).filter((p) => p.rule !== 'overview-label');
const ROLES = ['architect', 'implementer', 'qa'];
const states = (...list) => ({ slices: list.map((state, at) => ({ slice: `S${at + 1}`, state })) });

test('overviewOf reads the section to the next heading outside a fence, or null', () => {
  const md = ['# T', '', '## Overview', '', 'Plain text.', '', '```', '## not a heading', '```', '', '## 1. Problem', 'Other.'].join('\n');
  assert.equal(overviewOf(md), 'Plain text.\n\n```\n## not a heading\n```');
  assert.equal(overviewOf('# T\n\n## 1. Problem\n\nNo overview.\n'), null);
  assert.equal(overviewOf('## Overview\n\n## 1. Problem\n'), null);
});

test('overviewBlock is null without an overview, else heading, text, built line', () => {
  assert.equal(overviewBlock('## 1. Problem\n', states('integrated')), null);
  assert.equal(overviewBlock('## Overview\n\nText.\n\n## 1. P\n', states('integrated', 'planned', 'planned')), '## Overview\n\nText.\n\nBuilt so far: 1 of 3 parts.');
});

test('the built line follows the record', () => {
  assert.equal(builtLine(states('integrated', 'pushed', 'planned')), 'Built so far: 1 of 3 parts.');
  assert.equal(builtLine(states('integrated', 'integrated (S2)', 'planned')), 'Built so far: 2 of 3 parts.');
  const rows = [...states('integrated', 'integrated', 'integrated').slices, { slice: 'feature', state: 'pushed' }, { slice: 'pr-overview', state: 'planned' }];
  assert.equal(builtLine({ slices: rows }), 'Built so far: 3 of 3 parts.', 'the feature row is no part');
  assert.equal(builtLine({}), 'Built so far: 0 of 0 parts.');
});

test('ids are refused, one problem each', () => {
  for (const token of ['S2', 'itm_ab12', 'A3', 'L1', 'ADR 0190', 'implementer']) {
    const found = overviewProblems(`This change touches ${token} today.`, ROLES);
    assert.deepEqual(found.map((p) => [p.line, p.rule]), [[1, 'overview-token']], token);
  }
  assert.deepEqual(overviewProblems('The pilot opens a PR.', ROLES), []);
  assert.deepEqual(overviewProblems('The change is `S2` here.', ROLES).map((p) => p.rule), ['overview-token']);
  assert.equal(overviewProblems('ok\nthen S1 and L2', ROLES).filter((p) => p.line === 2).length, 2);
});

test('length rules: over 150 words, or sentences averaging over 20 words', () => {
  const words = (n) => Array(n).fill('word').join(' ');
  assert.deepEqual(overviewProblems(`${words(10)}. `.repeat(15).trim(), ROLES), []);
  assert.deepEqual(overviewProblems(`${words(10)}. `.repeat(16).trim(), ROLES).map((p) => p.rule), ['overview-long']);
  assert.deepEqual(overviewProblems(`${words(10)}. `.repeat(14) + words(10), ROLES), [], 'exactly 150 words is allowed');
  assert.deepEqual(overviewProblems(`${words(10)}. `.repeat(14) + words(11), ROLES).map((p) => p.rule), ['overview-long']);
  assert.deepEqual(overviewProblems('The Implementer and QA.', []), [], 'no roles, no role rule');
  assert.equal(overviewProblems('The Implementer and QA.', ROLES).length, 2, 'role words match any case');
  assert.deepEqual(overviewProblems(`${words(21)}.`, ROLES).map((p) => p.rule), ['overview-sentences']);
  assert.deepEqual(overviewProblems(`${words(20)}.`, ROLES), []);
});

test('a What changes label is read, and its absence is a problem', () => {
  assert.equal(whatChangesOf('- **Why**: x.\n- **What changes**: the deck is faster.  '), 'the deck is faster.');
  assert.equal(whatChangesOf('- **What change**: the deck is faster.'), null);
  assert.equal(whatChangesOf('- **What changes**:\n- **Why**: x.'), null, 'an empty label does not borrow the next line');
  assert.deepEqual(allProblems('- **What change**: the deck is faster.', ROLES).map((p) => [p.line, p.rule]), [[1, 'overview-label']]);
  assert.deepEqual(allProblems('- **What changes**: the deck is faster.', ROLES), []);
});

// plain-words S1: the one token list both plain checks use.
test('plainProblems names each jargon token, one plain-token problem each', () => {
  const found = plainProblems('fixed at 36102bf0 in deck/store.mjs per FUND-F1 and itm_be82632810', []);
  assert.deepEqual(found.map((p) => p.rule), ['plain-token', 'plain-token', 'plain-token', 'plain-token']);
  const messages = found.map((p) => p.message).join('\n');
  for (const token of ['36102bf0', 'deck/store.mjs', 'FUND-F1', 'itm_be82632810']) assert.match(messages, new RegExp(token.replace('.', '\\.')), token);
  assert.equal(plainProblems('QA F2 still stands.', []).length, 1, 'a QA finding id');
  assert.equal(plainProblems('A run of 1234567 or deadbeef, and before/after, is plain.', []).length, 0, 'hex needs a digit and a letter; a path needs an extension');
  assert.deepEqual(plainProblems('see scripts/test/pr-overview.test.mjs', []).map((p) => p.message), ['a path: scripts/test/pr-overview.test.mjs'], 'a name with dots');
  assert.deepEqual(plainProblems('see abc1234/x.mjs', []).map((p) => p.message), ['a path: abc1234/x.mjs'], 'one token, not a sha and a path');
});

test('a token is quoted with backticks stripped, cut to 40 chars', () => {
  const [role] = plainProblems('ask `qa` now', ['`qa`']);
  assert.equal(role.message, 'a crew role name: qa');
  const long = `deck/${'x'.repeat(60)}.mjs`;
  const [path] = plainProblems(`see ${long}.`, []);
  assert.ok(path.message.endsWith(long.slice(0, 40)), path.message);
});

// QA's reply on the 2026-12-14 security ticket, read from the deck store: the illustration a plain answer is held to.
const EXEMPLAR = [
  'Straight answer: a modest improvement, on thin evidence, at a real cost. Not a regression in anything I measured.',
  '',
  'Better:',
  '- Same planted path traversal: the old reviewer found it but let it through (WARN). The new one blocked it, 2 of 2 runs. Same harmless twin: neither flagged it, 0 false positives both arms.',
  "- New `/pilot:security-sweep` (whole repo, on request) found the fixture's planted bug at its line and left the safe twin alone.",
  '- A gate2 can no longer claim `Security: not triggered` when the feature touched agents/, hooks/, skills/ or settings.',
  '',
  'Worse or costlier:',
  '- Reviewer moved Sonnet → Opus: each review costs more.',
  '- 678KB of pinned third-party method ships in the plugin: more to carry and re-pin.',
  '- `npm audit` is gone (your question timed out to "delete"). A diff that adds a vulnerable package version is no longer checked against advisories.',
  '- Review is now once per ticket, not per slice, so a bad slice is caught later.',
  '',
  "How sure: not very. The before/after is 8 runs on 1 toy diff of 1 bug class. The real-PR look (electrical-sales) found nothing to fix. That fits \"no harm\", but it can't show a gain.",
  '',
  "My read: sign off if the extra Opus cost per review is acceptable to you. If you want proof first, Not yet and I'd ask for a bigger eval: 5+ bug classes, real PRs.",
].join('\n');

test('the exemplar answer has no jargon token', () => {
  assert.deepEqual(plainProblems(EXEMPLAR, []).filter((p) => p.rule === 'plain-token'), []);
});

test('a hostile body is one plain-long problem, answered within 1 s', () => {
  const body = `${'a/'.repeat(50_000)}${'0123456789abcdef'.repeat(6_250)}`;
  assert.ok(body.length >= 200_000);
  const started = performance.now();
  const found = plainProblems(body, ROLES);
  const took = performance.now() - started;
  assert.deepEqual(found.map((p) => [p.line, p.rule]), [[1, 'plain-long']]);
  assert.ok(took < 1000, `${took} ms`);
  assert.equal(plainProblems('x'.repeat(PLAIN_MAX_CHARS), []).length, 0, 'at the bound the text is scanned');
  assert.deepEqual(plainProblems('x'.repeat(PLAIN_MAX_CHARS + 1), []).map((p) => p.rule), ['plain-long'], 'one past it is not');
});

test('an overview over the bound is one overview-long, never passed', () => {
  const found = overviewProblems(`- **What changes**: ${'word '.repeat(PLAIN_MAX_CHARS / 5)}S2.`, ROLES);
  assert.deepEqual(found.map((p) => p.rule), ['overview-long']);
  assert.match(found[0].message, /chars/);
  const started = performance.now();
  assert.deepEqual(overviewProblems(' \n'.repeat(100_000), ROLES).map((p) => p.rule), ['overview-long'], 'a whitespace body is not read for its label');
  assert.ok(performance.now() - started < 1000);
});

test('crewRoles lists agents/pilot-*.md minus the prefix', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roles-'));
  try {
    for (const name of ['pilot.md', 'pilot-qa.md', 'pilot-co-pilot.md', 'go-reviewer.md']) fs.writeFileSync(path.join(dir, name), '');
    assert.deepEqual(crewRoles(dir), ['co-pilot', 'qa']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
