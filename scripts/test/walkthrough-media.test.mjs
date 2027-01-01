/**
 * The walkthrough's pictures-and-recordings rule (deck-media S10, spec 10 and 5): the
 * limits it names are the deck's own, read from `LIMITS`, so a limit changed in one place
 * and not the other turns this red. QA's prompt pin is checked unchanged, since the rule is
 * read by path and must not grow QA's prompt. The rule's wording is not pinned.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LIMITS } from '../../deck/media-limits.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WALKTHROUGH = 'skills/pilot-walkthrough/SKILL.md';
const MB = 1024 * 1024;

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** The walkthrough skill plus any repository markdown file it names by path, so the rule may move to a file it loads. */
const ruleText = () => {
  const skill = read(WALKTHROUGH);
  const named = [...skill.matchAll(/`((?:skills|docs|agents)\/[\w./-]+\.md)`/g)].map((m) => m[1]);
  return [skill, ...named.filter((rel) => fs.existsSync(path.join(ROOT, rel))).map(read)].join('\n');
};

/** The body of the `## Pictures and recordings` section, up to the next level-2 heading. */
const section = (text) => /^## Pictures and recordings\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1];

test('the rule names the deck\'s own recording limits', () => {
  const body = section(ruleText());
  assert.ok(body, 'no "## Pictures and recordings" section in the walkthrough rule');
  const seconds = Number(/(\d+)\s*s\b/.exec(body)?.[1]);
  const megabytes = Number(/(\d+)\s*MB\b/.exec(body)?.[1]);
  const perTicket = Number(/(\d+)\s+(?:recordings\s+)?(?:per|a|on each)\s+ticket/i.exec(body)?.[1]);
  assert.equal(seconds, LIMITS.recording.ms / 1000, 'the length limit differs from LIMITS.recording.ms');
  assert.equal(megabytes, LIMITS.recording.bytes / MB, 'the size limit differs from LIMITS.recording.bytes');
  assert.equal(perTicket, LIMITS.recording.perTicket, 'the per-ticket count differs from LIMITS.recording.perTicket');
});

test('QA\'s prompt pin moves only by a decision of its own', () => {
  // The bound in qa-preview.test.mjs is repeated here, so a raise is made twice and on purpose (last: run-from-deck S2, +126).
  const pins = [...read('scripts/test/qa-preview.test.mjs').matchAll(/own <= ([\d.]+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(pins, [5746.5]);
});
