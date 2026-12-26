/**
 * security-reviewer S1, S4 (spec 3, 4; A2, A4): the security trigger list lives in the skill;
 * cloudflare-security-audit S4 moved the review it gates from step 5 to the per-ticket step 7.
 * What stays is the forbidden-pattern lints and the fundamentalist's tool grant; the phrase
 * pins that once held the trigger wording are gone (crew-tests-behaviour S10, L5): prose is
 * not a test target.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('the fundamentalist still spawns no reviewer', () => {
  // cheaper-crew S2 (spec 4) gave it one child, the evidence runner, and no other (A2).
  const source = fs.readFileSync(path.join(ROOT, 'agents/pilot-fundamentalist.md'), 'utf8');
  const tools = /^tools: (.*)$/m.exec(source);
  assert.ok(tools, 'the fundamentalist has no tools line');
  const grants = [...tools[1].matchAll(/\bAgent\b(\([^)]*\))?/g)].map(([, list]) => list);
  assert.deepEqual(grants, ['(pilot:pilot-evidence-runner)'], 'the fundamentalist may spawn its runner only (A2)');
});
