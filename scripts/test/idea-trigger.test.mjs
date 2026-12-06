/**
 * The opportunity analyst's two triggers (smaller-start-prompt S13, spec 13, 15; L13, A6, A9).
 * A `case:` from the problem analyst and an `idea:` from the chat both reach the analyst, so the
 * pilot's start line, its routing skill, the analyst and its method each name both. The idea
 * trigger's cap and its worked borderline cases sit in `pilot-problems`, where the pilot reads
 * them at the step; the cases are A9's seven asks with the verdicts the user confirmed on
 * itm_cd9a9eab23b8.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pilotProse } from './lib/pilot-prose.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const ROUTING = 'skills/pilot-problems/SKILL.md';
const ANALYST = 'agents/pilot-opportunity-analyst.md';
const METHOD = 'skills/opportunity-analysis/SKILL.md';

test('both triggers are named where the analyst is routed, defined and run', () => {
  for (const file of [ROUTING, ANALYST, METHOD]) {
    const text = read(file);
    for (const trigger of ['case:', 'idea:']) {
      assert.ok(text.includes(`\`${trigger}`), `${file} does not name the \`${trigger}\` trigger`);
    }
  }
  // The pilot's always-loaded line that sends it to pilot-problems names both, so either reaches the skill.
  const pointer = pilotProse().split('\n').filter((line) => line.includes('Read `${CLAUDE_PLUGIN_ROOT}/skills/pilot-problems/SKILL.md`'));
  assert.equal(pointer.length, 1, 'the pilot prose reads pilot-problems from one line');
  for (const trigger of ['case:', 'idea:']) assert.ok(pointer[0].includes(`\`${trigger}`), `the line that reads pilot-problems does not name \`${trigger}\``);
});

test('the analyst description names both triggers inside the 350-char cap', () => {
  const description = /^description: (.*)$/m.exec(read(ANALYST))?.[1] ?? '';
  assert.match(description, /`case:`/);
  assert.match(description, /`idea:/);
  assert.ok(description.length <= 350, `description is ${description.length} chars`);
});

/** The `## <heading>` section of a markdown text, up to the next `## `. */
function section(text, heading) {
  const start = text.indexOf(`\n${heading}\n`);
  assert.ok(start >= 0, `no ${heading}`);
  const rest = text.slice(start + heading.length + 2);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

test('the idea cap is stated: 1 per chat thread, 3 per 7 days per deck', () => {
  const idea = section(read(ROUTING), '## An idea goes to the opportunity analyst');
  assert.match(idea, /\b1 per chat thread\b/);
  assert.match(idea, /\b3 per 7 days\b/);
});

// A9 as the user confirmed it on itm_cd9a9eab23b8: fires on 1, 2, 7; asks on 3; ticket on 4, 5, 6.
const A9 = [
  ['can we make the deck faster?', 'fires'],
  ['i want the analyst to trigger more', 'fires'],
  ['should we move CI to self-hosted runners?', 'asks'],
  ['add something to ping me when gate2 is ready', 'ticket'],
  ['fix the flaky test in tickets.test.mjs', 'ticket'],
  ['add RLS to this table', 'ticket'],
  ['what would it take to run pilot on linux?', 'fires'],
];

test('the worked cases are A9\'s seven asks, each with its verdict', () => {
  const idea = section(read(ROUTING), '## An idea goes to the opportunity analyst');
  const rows = idea.split('\n')
    .map((line) => /^\| \d+ \| "(.+)" \| (fires|asks|ticket)\b/.exec(line))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, A9);
});
