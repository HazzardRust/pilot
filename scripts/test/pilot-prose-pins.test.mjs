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
  ['scripts/test/pilot-prose-pins.test.mjs', 'this lint'],
]);

/** A line that names pilot.md's path and hands it to `read` or `readFileSync`, without going through pilotProse. */
const READS_PILOT_MD = /(?:readFileSync|\bread)\w*\([^)]*(?:agents\/pilot\.md|'agents',\s*'pilot\.md')/;

const testFiles = DIRS.flatMap((dir) =>
  fs.readdirSync(path.join(ROOT, dir)).filter((name) => name.endsWith('.test.mjs')).map((name) => `${dir}/${name}`));

test('no test reads the pilot.md body directly', () => {
  // lint: a grep over the test files, the pins read through pilotProse() or sectionOf()
  const direct = [];
  for (const rel of testFiles) {
    if (DIRECT_READ_OK.has(rel)) continue;
    fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n').forEach((line, i) => {
      if (READS_PILOT_MD.test(line) && !line.includes('pilotProse')) direct.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(direct, [], 'these lines read agents/pilot.md directly; read it through lib/pilot-prose.mjs');
});

test('the grep sees a direct read', () => {
  assert.ok(READS_PILOT_MD.test("const pilot = read('agents/pilot.md');"));
  assert.ok(READS_PILOT_MD.test("fs.readFileSync(path.join(ROOT, 'agents', 'pilot.md'), 'utf8')"));
  assert.ok(!READS_PILOT_MD.test("const x = rel === 'agents/pilot.md' ? pilotProse() : read(rel);"));
});
