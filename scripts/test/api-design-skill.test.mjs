/**
 * api-design-skill S1 (spec 1-4, 6, 8): lint the shape of `skills/api-design/SKILL.md` and the
 * one sentence that sends the architect to it. Each pin reads a heading, a bullet's source tail
 * or one section; only the missing, needless and every-item-at-once pins read a word of a
 * look-for, the three words spec 8 names, so any other rewording keeps every pin green.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bodyOf, fieldOf, flat, read, sectionOf } from './lib/area-file.mjs';

const SKILL = 'skills/api-design/SKILL.md';
const HEADINGS = [
  'The whole surface',
  'Whether it should exist',
  'What the caller experiences',
  'What crosses the boundary',
  'How it changes',
];

/** The `- ` bullets of a section, each joined to one line with its indented continuation lines. */
function bulletsOf(section) {
  const bullets = [];
  for (const line of section.split('\n')) {
    if (line.startsWith('- ')) bullets.push(line.slice(2).trim());
    else if (/^\s+\S/.test(line) && bullets.length) bullets[bullets.length - 1] += ` ${line.trim()}`;
  }
  return bullets;
}

/**
 * A look-for: a question, then one parenthesised source ending in its year, either the year
 * published or `undated, read <year>`, optionally followed by the secondary it was read `via`.
 */
const SOURCED_QUESTION = /\? \([^()]+, (?:undated, read )?\d{4}(?:, via [^(),]+)?\)$/;

test('the skill has the five headings in order', () => {
  const source = read(SKILL);
  assert.equal(fieldOf(source, 'name'), 'api-design');
  assert.ok(fieldOf(source, 'description'), 'the skill has no description');
  const headings = [...bodyOf(source).matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
  assert.deepEqual(headings, HEADINGS);
});

test('every look-for is a sourced question', () => {
  const source = read(SKILL);
  for (const heading of HEADINGS) {
    const bullets = bulletsOf(sectionOf(source, heading));
    assert.ok(bullets.length > 0, `## ${heading} has no look-for`);
    for (const bullet of bullets) assert.match(bullet, SOURCED_QUESTION, `## ${heading}: not a sourced question`);
  }
});

test('the skill teaches no generic rules', () => {
  const headings = [...read(SKILL).matchAll(/^#+ (.+)$/gm)].map((match) => match[1]);
  for (const heading of headings) {
    assert.doesNotMatch(heading, /how to|naming|status code|pagination/i);
    assert.doesNotMatch(heading, /\bREST\b/);
  }
});

test('the architect reads it on condition', () => {
  const section = flat(sectionOf(read('agents/pilot-architect.md'), 'Read before you design'));
  assert.ok(section.includes(SKILL), 'the architect does not name the skill');
  assert.match(section, /adds or changes an API/, 'the architect reads it with no condition');
  assert.match(section, /§3 names the (?:whole )?(?:API )?surface/, '§3 is not asked to name the surface');
  assert.doesNotMatch(fieldOf(read('agents/pilot-architect.md'), 'skills') ?? '', /api-design/, 'the skill is preloaded');
});

test('the architect reads it from the plugin root, not the repo', () => {
  const section = flat(sectionOf(read('agents/pilot-architect.md'), 'Read before you design'));
  assert.match(section, /\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/api-design\/SKILL\.md/, 'the read path lacks the ${CLAUDE_PLUGIN_ROOT}/ prefix');
});

test('the first section states the whole-surface rule', () => {
  const section = flat(sectionOf(read(SKILL), 'The whole surface'));
  assert.match(section, /read against the whole API surface it belongs to.*never the diff alone/);
});

test('a missing and a needless API are both asked about', () => {
  const source = read(SKILL);
  const exists = bulletsOf(sectionOf(source, 'Whether it should exist'));
  assert.ok(exists.some((bullet) => /\bmissing\b/i.test(bullet)), 'no look-for names a missing API');
  assert.ok(exists.some((bullet) => /\bneedless\b/i.test(bullet)), 'no look-for names a needless API');
  const crosses = bulletsOf(sectionOf(source, 'What crosses the boundary'));
  assert.ok(crosses.some((bullet) => /every item at once/i.test(bullet)), 'no look-for names every item at once');
});

test('the implementer does not cite it', () => {
  assert.doesNotMatch(read('agents/pilot-implementer.md'), /api-design/);
});
