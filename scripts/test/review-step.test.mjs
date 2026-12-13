/**
 * The implementer's review step verifies each blocking row in a fresh context before it
 * fixes or argues it (spec 11, 14; architecture A1). A CRITICAL or HIGH row goes to one
 * validator of the same reviewer type, briefed with the code-review contract's `## Verify`,
 * at most 3 per slice; a refuted row is dropped and the report counts it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

const reviewParagraph = () => {
  const text = read('agents/pilot-implementer.md');
  const start = text.indexOf('\nThen a fresh-context review');
  assert.ok(start >= 0, 'the review paragraph exists');
  const end = text.indexOf('\n## ', start);
  assert.ok(end > start, 'the review paragraph ends at the next heading');
  return text.slice(start, end);
};

test('the review step verifies blocking rows', () => {
  // lint: the paragraph names the contract section, the cap and the report line
  const p = reviewParagraph();
  assert.ok(p.includes('`## Verify`'), 'names the contract section `## Verify`');
  assert.match(p, /\b(3|three)\b/, 'states the cap of 3 validators');
  assert.ok(p.includes('`Refuted: <n> of <m> blocking`'), 'names the report line');
});

test('every slice spawns the bug finder (S4, spec 12)', () => {
  // lint: the sentence naming `pilot:bug-finder` carries no condition, and it is an allowed child type
  const p = reviewParagraph();
  const sentences = p.replace(/\s+/g, ' ').split(/(?<=\.) /).filter((s) => s.includes('`pilot:bug-finder`'));
  assert.ok(sentences.length > 0, 'the review paragraph names `pilot:bug-finder`');
  assert.doesNotMatch(sentences[0], /\b(if|when|unless|where)\b/, `its spawn is conditional: ${sentences[0]}`);
  const types = p.slice(p.indexOf('only these types'));
  assert.ok(types.includes('`pilot:bug-finder`'), 'the child types allow `pilot:bug-finder`');
});

test('the implementer writes one row per spawn (S13, spec 15)', () => {
  // lint: the report section names the count row grammar, and no per-finding `none` row
  const text = read('agents/pilot-implementer.md');
  const start = text.indexOf('\n## Report\n');
  assert.ok(start >= 0, 'the report section exists');
  const report = text.slice(start, text.indexOf('\n## ', start + 1));
  assert.ok(
    report.includes('`Review: <reviewer> <agentId> <C>/<H>/<M>/<L>/<P> <confirmed> <refuted> <fixed> <argued>`'),
    'names the Review: count row grammar',
  );
  assert.doesNotMatch(report, /`Review: <reviewer> <agentId> none/, 'names no none row');
  assert.doesNotMatch(report, /<file:line\|->/, 'names no per-finding file:line');
  assert.doesNotMatch(report, /past \d+ recorded lines/, 'names no past-cap count (A7 fell away)');
  // QA-F1: a bare `typescript-reviewer` split one reviewer into two rows of review-stats.
  assert.ok(report.includes('`<reviewer>` the subagent type as spawned (`pilot:typescript-reviewer`)'), 'names the reviewer as its subagent type');
});

test('the validator is no new agent type', () => {
  // lint: no validator agent is named among the child types
  assert.doesNotMatch(reviewParagraph(), /pilot:[\w-]*validat/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'agents', 'validator.md')), 'no validator agent file');
});
