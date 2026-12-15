/**
 * Lints on the voice rule of `docs/design/crew-voice-rules/architecture.md` and ADR 0056:
 * the rule is written as "no unasked explanation", never as brevity, because a brevity
 * rule reads as an incentive to think less (L3). The rule's wording is not pinned.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { flat, read, sectionOf } from './lib/area-file.mjs';
import { pilotProse } from './lib/pilot-prose.mjs';

const DEFINITIONS = [
  'pilot',
  'pilot-architect',
  'pilot-implementer',
  'pilot-qa',
  'pilot-explorer',
  'pilot-teacher',
  'pilot-auditor',
  'pilot-problem-analyst',
  'pilot-opportunity-analyst',
  'pilot-fundamentalist',
  'pilot-lander',
  'pilot-co-pilot',
];

test('every crew definition keeps its voice section', () => {
  for (const name of DEFINITIONS) {
    const heading = name === 'pilot' ? 'Writing to the user' : 'Voice';
    // lint: voice section exists
    assert.ok(sectionOf(read(`agents/${name}.md`), heading), `agents/${name}.md has no "## ${heading}" section`);
  }
});

// Every crew definition (plain-words S4 and S5, A2): its voice section points at the plain-words skill,
// by path, or by skill name for the lander, and the grammar-sacrificing line it replaces is gone from the whole definition.
const POINTER = /\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/plain-words\/SKILL\.md/;
const LANDER_POINTER = /`pilot:plain-words`/;

test('every crew definition points at the plain-words skill and keeps its grammar', () => {
  for (const name of DEFINITIONS) {
    const heading = name === 'pilot' ? 'Writing to the user' : 'Voice';
    const source = read(`agents/${name}.md`);
    // lint: the voice section names the skill
    assert.match(sectionOf(source, heading), name === 'pilot-lander' ? LANDER_POINTER : POINTER,`agents/${name}.md "## ${heading}" points at no plain-words skill`);
    // lint: the line telling the writer to drop grammar is absent
    assert.doesNotMatch(flat(source), /sacrifice grammatical accuracy/i, `agents/${name}.md still sacrifices grammar`);
  }
});

const sentences =(text) => text.split(/(?<=[.!?])\s+/);

test('no crew definition phrases the rule as brevity or less thinking', () => {
  // lint: the voice rule is never written as brevity or less thinking (L3)
  for (const name of DEFINITIONS) {
    const source = flat(read(`agents/${name}.md`));
    for (const phrase of [/less verbos/i, /\bbe brief\b/i, /think less/i, /less thinking/i]) {
      assert.doesNotMatch(source, phrase, `agents/${name}.md: the rule is never written as ${phrase}`);
    }
  }
});

test("the pilot's question body asks for no evidence", () => {
  const source = pilotProse();
  const start = source.indexOf('\n### 3. Grilling');
  assert.notEqual(start, -1, 'agents/pilot.md has no "### 3. Grilling" step');
  const step = flat(source.slice(start, source.indexOf('\n### ', start + 1)));
  // lint: no sentence giving the grilling question's body asks for evidence (short-by-default A2)
  for (const body of sentences(step).filter((sentence) => /^Its body is\b/.test(sentence))) {
    assert.doesNotMatch(body, /\bthe evidence\b/i, 'the question body asks for no evidence (A2)');
  }
});
