/**
 * smaller-start-prompt S2 (spec 4; L5): a test that pins pilot text reads it through
 * `lib/pilot-prose.mjs`, so a section moved into a step skill is still read where it went.
 * This lints the tests themselves: no test reads the body of `agents/pilot.md` directly.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIRS = ['scripts/test', 'deck/test'];

/** Tests that read pilot.md for something other than its pin-able body, and why. */
const DIRECT_READ_OK = new Map([
  ['deck/test/ticket-live-scope.test.mjs', 'reads only the `tools:` frontmatter field'],
  ['scripts/test/start-text.test.mjs', 'asserts a section is out of pilot.md itself, which is what the start pin measures'],
  ['scripts/test/handoff-wording.test.mjs', 'names the path in a comment only'],
  ['scripts/test/measure-prompt.test.mjs', 'writes its own fixture pilot.md in a temp root'],
  ['scripts/test/vocabulary-guard.test.mjs', 'passes the path as a string to the guard, which reads nothing'],
  ['scripts/test/pilot-prose-pins.test.mjs', 'this lint'],
]);

/** The path of pilot.md as a test names it: one string, or the pieces of a path.join. */
const NAMES_PILOT_MD = /agents\/pilot\.md|'agents',\s*'pilot\.md'/;
const READS_PROSE = /from '(?:\.\/|\.\.\/\.\.\/scripts\/test\/)lib\/pilot-prose\.mjs'/;

/** A test source that names pilot.md's path must read text through pilotProse, whatever the shape of the read. */
const readsBodyDirectly = (source) => NAMES_PILOT_MD.test(source) && !READS_PROSE.test(source);

const testFiles = DIRS.flatMap((dir) =>
  fs.readdirSync(path.join(ROOT, dir)).filter((name) => name.endsWith('.test.mjs')).map((name) => `${dir}/${name}`));

test('no test reads the pilot.md body directly', () => {
  // lint: a scan over whole test files, the pins read through pilotProse() or sectionOf()
  const direct = testFiles.filter((rel) => !DIRECT_READ_OK.has(rel) && readsBodyDirectly(fs.readFileSync(path.join(ROOT, rel), 'utf8')));
  assert.deepEqual(direct, [], 'these tests name agents/pilot.md without importing lib/pilot-prose.mjs');
});

test('the scan sees a path held in a constant, a path.join and a plain read', () => {
  assert.ok(readsBodyDirectly("const PILOT_MD = path.join(ROOT, 'agents', 'pilot.md');\nfs.readFileSync(PILOT_MD, 'utf8');"));
  assert.ok(readsBodyDirectly("const pilot = read('agents/pilot.md');"));
  assert.ok(!readsBodyDirectly("import { pilotProse } from './lib/pilot-prose.mjs';\nconst x = rel === 'agents/pilot.md' ? pilotProse() : read(rel);"));
});
