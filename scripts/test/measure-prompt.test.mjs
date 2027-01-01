// `scripts/measure-prompt.mjs` (independence S1, spec line 7), pinned on a fixture
// repository and a fixture home whose sizes this test chose; the real `~/.claude` is never read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'measure-prompt.mjs');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { measure, formatTable } = await import('../measure-prompt.mjs');

const TOOL_A = { name: 'deck_post', description: 'post', inputSchema: { type: 'object' } };
const TOOL_B = { name: 'deck_reply', description: 'reply', inputSchema: { type: 'object' } };
const toolBytes = (tool) => Buffer.byteLength(JSON.stringify(tool));

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-measure-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'repo');
  const home = path.join(dir, 'home');
  // Bodies are counted after the frontmatter; each is a known byte count.
  write(path.join(root, 'agents', 'pilot.md'),
    '---\nname: pilot\ntools: Read, mcp__plugin_pilot_deck__deck_post, mcp__plugin_pilot_deck__deck_reply\ninitialPrompt: /pilot:lead\n---\n' + 'p'.repeat(100));
  write(path.join(root, 'agents', 'pilot-helper.md'),
    '---\r\nname: pilot-helper\r\ntools: Read, mcp__plugin_pilot_deck__deck_reply\r\nskills: [one, two]\r\n---\r\n' + 'h'.repeat(40));
  write(path.join(root, 'agents', 'pilot-plain.md'),
    '---\nname: pilot-plain\ntools: Agent(a, b), mcp__plugin_pilot_deck\nskills:\n- one\n- one\n---\n' + 'x'.repeat(8));
  write(path.join(root, 'agents', 'reviewer.md'), '---\nname: reviewer\n---\n' + 'r'.repeat(999));
  write(path.join(root, 'agents', 'bug-finder.md'), '---\nname: bug-finder\n---\n' + 'f'.repeat(16));
  write(path.join(root, 'skills', 'lead', 'SKILL.md'), '---\nname: lead\n---\n' + 'l'.repeat(200));
  write(path.join(root, 'skills', 'one', 'SKILL.md'), '---\nname: one\n---\n' + 'o'.repeat(12));
  write(path.join(root, 'skills', 'two', 'SKILL.md'), 't'.repeat(20));
  write(path.join(root, 'deck', 'tools.mjs'), `export const TOOLS = ${JSON.stringify([TOOL_A, TOOL_B])};\n`);
  write(path.join(home, '.claude', 'CLAUDE.md'), 'c'.repeat(30));
  write(path.join(home, '.claude', 'rules', 'always.md'), 'a'.repeat(50));
  write(path.join(home, '.claude', 'rules', 'common', 'also.md'), '---\ndescription: d\n---\n' + 'b'.repeat(4));
  write(path.join(home, '.claude', 'rules', 'react', 'scoped.md'), '---\npaths:\n  - "**/*.tsx"\n---\n' + 'z'.repeat(500));
  write(path.join(home, '.claude', 'rules', 'notes.txt'), 'n'.repeat(700));
  return { root, home };
}

// always.md 50 + also.md whole file (23 + 4) + CLAUDE.md 30
const RULES = 50 + 27 + 30;

test('every crew agent gets a row, and only the crew', async (t) => {
  const rows = await measure(fixture(t));
  // The bug finder is crew (code-review-overhaul S4): the pilot's children spawn it on every slice.
  assert.deepEqual(rows.map((row) => row.agent), ['bug-finder', 'pilot', 'pilot-helper', 'pilot-plain']);
});

test('the lead row adds its body, its initialPrompt skill, the rules and its granted deck tools', async (t) => {
  const [, lead] = await measure(fixture(t));
  assert.deepEqual(lead, {
    agent: 'pilot',
    definition: 100,
    skills: 200,
    rules: RULES,
    tools: toolBytes(TOOL_A) + toolBytes(TOOL_B),
    total: 100 + 200 + RULES + toolBytes(TOOL_A) + toolBytes(TOOL_B),
  });
});

test('skills inline or as a block are summed once each, and a bare server grant takes every deck tool', async (t) => {
  const [, , helper, plain] = await measure(fixture(t));
  assert.deepEqual([helper.definition, helper.skills, helper.tools], [40, 12 + 20, toolBytes(TOOL_B)]);
  assert.deepEqual([plain.definition, plain.skills, plain.tools], [8, 12, toolBytes(TOOL_A) + toolBytes(TOOL_B)]);
  assert.equal(plain.total, 8 + 12 + RULES + plain.tools);
});

test('a plugin-qualified preload counts the plugin\'s own skill (code-review-overhaul S12)', async (t) => {
  const paths = fixture(t);
  write(path.join(paths.root, 'agents', 'bug-finder.md'), '---\nname: bug-finder\nskills: [pilot:one]\n---\n' + 'f'.repeat(16));
  const [finder] = await measure(paths);
  assert.equal(finder.skills, 12);
});

test('a preloaded skill with no SKILL.md fails loudly rather than counting as zero', async (t) => {
  const paths = fixture(t);
  fs.rmSync(path.join(paths.root, 'skills', 'two'), { recursive: true });
  await assert.rejects(measure(paths), /two/);
});

test('the table prints one row per agent in tokens, bytes divided by four', async (t) => {
  const rows = await measure(fixture(t));
  const table = formatTable(rows);
  const lead = table.split('\n').find((line) => line.startsWith('| pilot |'));
  assert.equal(lead, `| pilot | 25 | 50 | 27 | ${Math.round(148 / 4)} | ${Math.round((100 + 200 + RULES + 148) / 4)} |`);
});

test('the command prints the table, and --json prints the rows', (t) => {
  const { root, home } = fixture(t);
  const run = (...extra) => spawnSync(process.execPath, [SCRIPT, '--root', root, '--home', home, ...extra], { encoding: 'utf8' });
  const table = run();
  assert.equal(table.status, 0, table.stderr);
  assert.match(table.stdout, /^\| Agent \| Definition \| Preloaded skills \| Unconditional rules \| Deck tool schemas \| Total \|$/m);
  const json = run('--json');
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout).map((row) => row.rules), [RULES, RULES, RULES, RULES]);
});

// pilot's own share, in tokens. History: ADR 0251; a raise's reason: its commit (git log -L '/own <= /,+1:scripts/test/measure-prompt.test.mjs').
test('the pilot pin holds at its new number', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-share-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const rows = await measure({ root: ROOT, home });
  const pilot = rows.find((row) => row.agent === 'pilot');
  const own = (pilot.definition + pilot.skills + pilot.tools) / 4;
  // +20.5 (fewest-user-steps S3): deck_status's `strike` schema; a bare `strike` cannot fit the architect's 0 headroom either.
  // +133.75 (run-from-deck S2): deck_post's `run` schema, most of it the guidance signed at Gate 1; its field notes were cut first.
  // +16.5 (run-from-deck S4): `admin` in deck_post's `run` schema, its note cut to three words.
  // +3.25 (merge of walkthrough-pictures): its "or walkthrough" in pilot.md fitted the slack that run-from-deck's schema had already taken.
  assert.ok(own <= 7875, `pilot's own share is ${own} tokens, over its 7875`);
});

// pilot-explorer's own share, in tokens. History: ADR 0251; a raise's reason: its commit (git log -L "/^  assert.*pilot-explorer's own share is/,+1:scripts/test/measure-prompt.test.mjs").
test("the explorer's own share stays at or under its pin", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'share-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const rows = await measure({ root: ROOT, home });
  const row = rows.find((row) => row.agent === 'pilot-explorer');
  const own = (row.definition + row.skills + row.tools) / 4;
  // -5 (plain-words S5): the voice section points at the plain-words skill, which carries the grammar and security lines it drops.
  assert.ok(own <= 2537.5, `pilot-explorer's own share is ${own} tokens, over its 2537.5`);
});

// pilot-architect's own share, in tokens. History: ADR 0251; a raise's reason: its commit (git log -L "/^  assert.*pilot-architect's own share is/,+1:scripts/test/measure-prompt.test.mjs").
test("the architect's own share stays at or under its pin", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'share-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const rows = await measure({ root: ROOT, home });
  const row = rows.find((row) => row.agent === 'pilot-architect');
  const own = (row.definition + row.skills + row.tools) / 4;
  // +26.5 (fewest-user-steps S3): deck_status's `strike` schema, at its shortest that still states the contract.
  // -13.5 (plain-words S5): the voice section points at the plain-words skill, which carries the grammar and security lines it drops.
  // +138.75 (run-from-deck S2): deck_post's `run` schema, most of it the guidance signed at Gate 1; its field notes were cut first.
  // +16.5 (run-from-deck S4): `admin` in deck_post's `run` schema, its note cut to three words.
  assert.ok(own <= 11401.5, `pilot-architect's own share is ${own} tokens, over its 11401.5`);
});
