// self-right S9 (spec 1, 5; L10): no instruction names the retired short path, and Gate 2 has one exception, a self-right.
// The Gate 2 rule is signed text, so it is pinned word for word; no other phrase is.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const INSTRUCTIONS = ['agents', 'skills', 'rules', 'fixtures', 'deck/README.md', 'docs/OPERATING.md'];
const RETIRED = /short[-\s]+path/gi;

const GATE_2_RULE =
  'Every ticket has one. A self-right is not a ticket: it lands on the pilot branch with no Sign off, inside its bar, ' +
  'green in CI and read by a second agent; main still changes only by the main PR.';

test('no instruction names the short path', () => {
  // lint: forbidden pattern, a line break between the two words included
  const files = execFileSync('git', ['ls-files', '-z', '--', ...INSTRUCTIONS], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const place of INSTRUCTIONS) {
    assert.ok(files.some((rel) => rel === place || rel.startsWith(`${place}/`)), `${place} has no tracked file`);
  }
  const named = files.filter((rel) => fs.existsSync(path.join(ROOT, rel))).flatMap((rel) => (read(rel).match(RETIRED) ?? []).map(() => rel));
  assert.deepEqual(named, []);
});

test('the Gate 2 rule names its one exception', () => {
  const gates = read('rules/vertical-execution.md').replace(/\s+/g, ' ').split('## The two human gates')[1];
  assert.ok(gates, 'rules/vertical-execution.md has no "The two human gates" section');
  const parts = gates.split(GATE_2_RULE);
  assert.equal(parts.length, 2, 'the Gate 2 rule stands once');
  assert.ok(parts[0].includes('**Gate 2**'), 'the rule stands under Gate 2');
  assert.ok(parts[1].includes('An agent never passes either gate.'), 'and no agent passes either gate, after it');
});
