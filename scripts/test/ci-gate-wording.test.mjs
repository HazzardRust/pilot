// ci-gate S7 (spec 2, 3, 4; L4, L10, L11), smaller-start-prompt S9 (spec 17, 18, 20, 21): lint on the crew's
// definitions. A slice integrates over a pending check, a red one becomes a `Fixes:` slice, and a landing waits on
// CI once, QA's `pilot checks <sha> --wait` before the gate2. `skills/pilot-ci` lists every wait; the commands,
// their order and that list are pinned, not the wording.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sectionOf } from './lib/pilot-prose.mjs';
import { bodyOf } from './lib/area-file.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readLf = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
// The body past the frontmatter: the description summarises the steps, out of their order.
const agent = (name) => bodyOf(readLf(path.join('agents', `${name}.md`)));
// integrate-linux-leg S2 (spec 2, 3, 5; L3, L4): a wait may carry trailing flags, `--leg ubuntu-latest` or `45`.
const CHECKS_WAIT = /`pilot checks <[^>`]+> --wait[^`]*`/;
const LEG_WAIT = '`pilot checks <sha7> --wait --leg ubuntu-latest`';
const CI_SKILL = 'skills/pilot-ci/SKILL.md';

/** The paragraph or list item holding `index`: its lines up to a blank line or the next item's start. */
function blockAt(text, index) {
  const lines = text.split('\n');
  const isEdge = (line) => line.trim() === '' || /^\s*(?:\d+\.|-)\s/.test(line);
  let at = text.slice(0, index).split('\n').length - 1;
  let end = at + 1;
  while (at > 0 && !isEdge(lines[at]) && lines[at - 1].trim() !== '') at -= 1;
  while (end < lines.length && !isEdge(lines[end])) end += 1;
  return lines.slice(at, end).join('\n');
}

/** Every markdown file under agents/ and skills/ but the CI skill, as repo-relative paths. */
function crewFiles() {
  const out = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith('.md') && child !== CI_SKILL) out.push(child);
    }
  };
  walk('agents');
  walk('skills');
  return out;
}

/** The rows of the CI skill's `## Waits` table: `{ who, command, blocking, file }`. */
function waits() {
  const rows = sectionOf('## Waits').split('\n').filter((line) => /^\|/.test(line)).slice(2);
  return rows.map((line) => {
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    assert.equal(cells.length, 5, `a Waits row has step | who | command | blocking | file:line: ${line}`);
    const [, who, command, blocking, where] = cells;
    return { who, command, blocking: blocking.toLowerCase(), file: where.replace(/`/g, '').replace(/:\d+$/, '') };
  });
}

test('slices integrate over a pending check', () => {
  const text = agent('pilot-co-pilot');
  const at = text.search(CHECKS_WAIT);
  assert.ok(at >= 0, 'agents/pilot-co-pilot.md names no `pilot checks <sha7> --wait`');
  const block = blockAt(text, at);
  assert.match(block, /`integrated …[^`]*`[\s\S]*`pilot checks/, '`pilot checks` follows an `integrated …` line');
  assert.match(block, /run_in_background/, 'the per-slice check runs in the background');
  assert.match(block, /`Fixes:`/, 'a red check becomes a `Fixes:` slice');
  assert.match(block, /skills\/pilot-ci/, 'the step names the CI skill');
  assert.doesNotMatch(text, /integrate nothing more until/, 'the co-pilot never waits on a check to integrate');
  assert.ok(block.includes(LEG_WAIT), `the per-integrate wait reads the leg: ${LEG_WAIT}`);
  assert.match(block, /`failed gate: /, 'a red leg line routes as `failed gate: `');
});

test('one full wait before the fundamentalist', () => {
  const text = agent('pilot-co-pilot');
  const full = '`pilot checks <tip> --wait 45`';
  const at = text.indexOf(full);
  assert.ok(at >= 0, `agents/pilot-co-pilot.md names the full wait ${full}`);
  assert.ok(at < text.indexOf('spawn `pilot-fundamentalist`'), "the full wait comes before the fundamentalist's spawn");
  const block = blockAt(text, at);
  assert.doesNotMatch(block, /--leg/, 'the full wait reads every leg');
  assert.match(block, /`failed gate: /, 'a red full line routes as `failed gate: `');
  const fulls = (text.match(/`pilot checks <[^>`]+> --wait 45`/g) ?? []).length;
  assert.equal(fulls, 1, 'the co-pilot runs the full wait once');
});

test('one blocking wait per landing', () => {
  const rows = waits();
  const blocking = rows.filter((row) => row.blocking === 'yes');
  assert.equal(blocking.length, 1, `exactly one blocking wait, not ${blocking.map((row) => row.file).join(', ')}`);
  assert.equal(blocking[0].file, 'agents/pilot-qa.md', "the one blocking wait is QA's, before the gate2");
  for (const row of rows) assert.ok(['yes', 'no'].includes(row.blocking), `blocking is yes or no: ${row.blocking}`);
  // Every wait in the crew is a row, and every row a wait: a wait added anywhere must say whether it blocks.
  const found = new Map();
  for (const file of crewFiles()) {
    const count = (readLf(file).match(new RegExp(CHECKS_WAIT.source, 'g')) ?? []).length;
    if (count) found.set(file, count);
  }
  const listed = new Map();
  for (const row of rows) listed.set(row.file, (listed.get(row.file) ?? 0) + 1);
  assert.deepEqual(Object.fromEntries([...listed].sort()), Object.fromEntries([...found].sort()), `${CI_SKILL} lists each \`pilot checks <sha> --wait\` once`);
  // A wait that blocks nothing says so where it runs.
  for (const [file] of found) {
    if (file === blocking[0].file) continue;
    const text = readLf(file);
    for (const match of text.matchAll(new RegExp(CHECKS_WAIT.source, 'g'))) {
      assert.match(blockAt(text, match.index), /background/, `${file}: a non-blocking wait runs in the background`);
    }
  }
});

test('the lander reads the gate2\'s checks instead of waiting', () => {
  const text = agent('pilot-lander');
  assert.doesNotMatch(text, CHECKS_WAIT, 'agents/pilot-lander.md runs no `pilot checks <sha> --wait`');
  assert.match(text, /gate2's `checks`/, "the lander reads the gate2's `checks` field");
});

test('the pilot\'s short path reads checks after integrate', () => {
  const text = readLf('skills/pilot-slices/SKILL.md');
  const integrate = text.indexOf('`pilot integrate --dir');
  const at = text.search(CHECKS_WAIT);
  assert.ok(integrate >= 0 && at > integrate, 'skills/pilot-slices runs `pilot checks <sha7> --wait` after `pilot integrate`');
  assert.match(blockAt(text, at), /`Fixes:`/, 'red becomes a `Fixes:` slice');
  assert.match(blockAt(text, at), /skills\/pilot-ci/, 'the short path names the CI skill');
  assert.ok(blockAt(text, at).includes(LEG_WAIT), `the short path waits on the leg: ${LEG_WAIT}`);
});

test('QA posts the line', () => {
  const text = agent('pilot-qa');
  const at = text.search(CHECKS_WAIT);
  assert.ok(at >= 0, 'agents/pilot-qa.md names no `pilot checks <sha> --wait`');
  assert.match(blockAt(text, at), /`checks`/, 'the gate2 carries the printed line as its `checks` field');
  assert.match(blockAt(text, at), /skills\/pilot-ci/, "QA's wait names the CI skill");
  assert.doesNotMatch(text.match(CHECKS_WAIT)[0], /--leg/, "QA's wait reads every leg");
});
