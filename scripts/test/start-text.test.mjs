/**
 * smaller-start-prompt S1 (spec 1-4; L4, L5, L14): the start text is the chars of ours a
 * fresh pilot's first request carries: the pilot.md body, the always-loaded rules and the
 * agent list. Each part has a ceiling here, the start pins, so a part that grows goes red;
 * a slice that shrinks a part lowers its pin to the new measure.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startText, transcriptStart } from '../measure-start.mjs';
import { pilotProse, sectionOf } from './lib/pilot-prose.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * The start pins, in chars: each part's measure after S4-S6 (`node scripts/measure-start.mjs`:
 * pilot 22106, rules 7747, agentList 11101) plus 3%, rounded down (A8). The total's ceiling is
 * L14's target, from 74,447 in a real session's first request (transcript 05f9ece5).
 */
const PINS = { pilot: 22769, rules: 7979, agentList: 11434 };
const TARGET = 60000;

const tmpRoot = (t, files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'start-text-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
};

test('the start is three numbers', (t) => {
  const root = tmpRoot(t, {
    'agents/pilot.md': '---\nname: pilot\ntools: Agent(pilot:a, Explore), Read\n---\nHello pilot\n',
    'agents/a.md': '---\nname: a\ndescription: Does A.\ntools: Read, Grep\n---\nbody of a\n',
    'rules/always.md': '# Rule\n',
  });
  // "Hello pilot\n" is 12; "# Rule\n" is 7; "- pilot:a: Does A. (Tools: Read, Grep)" is 38, Explore left out.
  assert.deepEqual(startText({ root }), { pilot: 12, rules: 7, agentList: 38, total: 57 });
});

test('the total is under the target', () => {
  const real = startText({ root: ROOT });
  for (const part of Object.keys(PINS)) assert.ok(real[part] <= PINS[part], `${part} is ${real[part]} chars, over its pin ${PINS[part]}`);
  // The part pins (A8) sit well under the target, so they bite first; this line is L14's own ceiling.
  assert.ok(real.total <= TARGET, `the start is ${real.total} chars, over the ${TARGET} target`);
});

test('a padded pilot.md breaks the pin', (t) => {
  const real = startText({ root: ROOT });

  const copy = tmpRoot(t, {});
  for (const dir of ['agents', 'rules']) fs.cpSync(path.join(ROOT, dir), path.join(copy, dir), { recursive: true });
  const pilotFile = path.join(copy, 'agents', 'pilot.md');
  const text = fs.readFileSync(pilotFile, 'utf8').replace(/\r\n/g, '\n');
  fs.writeFileSync(pilotFile, text + 'x'.repeat(PINS.pilot - real.pilot + 1));
  assert.equal(startText({ root: copy }).pilot, PINS.pilot + 1);
});

/**
 * A first request as the harness logs it. The record and attachment shapes are the ones a real
 * pilot session's transcript carries (`api-request-shape`, `instructions`, `*_delta`); every
 * string is a placeholder, so no user data is copied.
 */
const TRANSCRIPT = [
  { type: 'mode', mode: 'default', sessionId: 's' },
  { type: 'attachment', attachment: { type: 'instructions', files: [
    { path: 'C:\\home\\.claude\\CLAUDE.md', type: 'User', content: 'user notes' },
    { path: 'C:\\home\\.claude\\pilot\\rules-root\\.claude\\rules\\law.md', type: 'Project', content: 'Law.\n' },
    { path: '/home/u/.claude/rules/b.md', type: 'User', content: 'B\n' },
  ] }, rendered: [{ content: '<system-reminder>\nuser notes Law.\n</system-reminder>' }] },
  { type: 'api-request-shape', shape: {
    system: [{ type: 'text', text: 'CLI' }, { type: 'text', text: 'You are the pilot.' }],
    tools: [{ name: 'T', description: 'd' }],
  } },
  { type: 'attachment', attachment: { type: 'deferred_tools_delta' }, rendered: [{ content: '<system-reminder>\nDD\n</system-reminder>' }] },
  { type: 'attachment', attachment: { type: 'agent_listing_delta' }, rendered: [{ content: '<system-reminder>\nAgents\n</system-reminder>' }] },
  { type: 'attachment', attachment: { type: 'mcp_instructions_delta' }, rendered: [{ content: '<system-reminder>\nM\n</system-reminder>' }] },
  { type: 'api-request-shape', shape: {
    system: [{ type: 'text', text: 'a later, longer request' }],
    tools: [{ name: 'T', description: 'd' }, { name: 'U', description: 'later' }],
  } },
  { type: 'attachment', attachment: { type: 'agent_listing_delta' }, rendered: [{ content: 'a later delta' }] },
];

const SCRIPT = path.join(ROOT, 'scripts', 'measure-start.mjs');
const jsonl = (t, text) => path.join(tmpRoot(t, { 'session.jsonl': text }), 'session.jsonl');

test('a transcript is split into parts', (t) => {
  const file = jsonl(t, TRANSCRIPT.map((record) => JSON.stringify(record)).join('\n') + '\n');
  // system "CLI" 3 + "You are the pilot." 18; tools '{"name":"T","description":"d"}' 30; rules "Law.\n" 5 +
  // "B\n" 2, the CLAUDE.md left out; each delta as sent: "<system-reminder>\n" 18 + body + "\n</system-reminder>" 19.
  assert.deepEqual(transcriptStart(file), { system: 21, tools: 30, rules: 7, agentList: 43, mcp: 38, deferred: 39, ours: 71 });
});

test('a transcript with no request, or a broken line, is refused', (t) => {
  assert.throws(() => transcriptStart(jsonl(t, JSON.stringify(TRANSCRIPT[0]) + '\n')), /no api-request-shape/);
  assert.throws(() => transcriptStart(jsonl(t, JSON.stringify(TRANSCRIPT[0]) + '\n{"type":\n')), /session\.jsonl:2 is not JSON/);
});

test('--transcript prints the parts, and exits 1 on an unreadable transcript and 2 with no path', (t) => {
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  const ok = run('--transcript', jsonl(t, TRANSCRIPT.map((record) => JSON.stringify(record)).join('\n')), '--json');
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).ours, 71);
  const missing = run('--transcript', path.join(tmpRoot(t, {}), 'absent.jsonl'));
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /absent\.jsonl/);
  assert.equal(run('--transcript').status, 2);
});

test('a section is read from the pilot prose, to the next heading of its level', (t) => {
  const root = tmpRoot(t, {
    'agents/pilot.md': '---\nname: pilot\n---\n```md\n## A\nfenced\n```\n## A\nin a\n## B\nin b\n',
    'skills/pilot-step/SKILL.md': '---\nname: pilot-step\n---\n## C\nbody c\n### sub\n```bash\n# a comment\n```\nmore\n## D\nin d\n',
    'skills/other/SKILL.md': '## E\nnot pilot prose\n',
  });
  assert.equal(sectionOf('## A', root), 'in a');
  assert.equal(sectionOf('## C', root), 'body c\n### sub\n```bash\n# a comment\n```\nmore');
  assert.equal(sectionOf('## D', root), 'in d');
  assert.throws(() => sectionOf('## E', root), /## E/);
  assert.doesNotMatch(pilotProse(root), /not pilot prose/);
});

test('every crew description is short', () => {
  // S5 (spec 1, 4; L7): a crew description is routing text the agent list carries into every
  // spawning agent's start, so it holds what, when and not-for, in at most 350 chars.
  const crew = fs.readdirSync(path.join(ROOT, 'agents')).filter((name) => /^pilot-.+\.md$/.test(name));
  assert.ok(crew.length > 0, 'no agents/pilot-*.md found');
  for (const name of crew) {
    const front = fs.readFileSync(path.join(ROOT, 'agents', name), 'utf8').replace(/\r\n/g, '\n').split('\n---\n')[0];
    const description = (/^description:(.*)$/m.exec(front)?.[1] ?? '').trim();
    assert.ok(description, `agents/${name} has no description`);
    assert.ok(description.length <= 350, `agents/${name} description is ${description.length} chars, over 350`);
  }
});

test('moved text is still pinned', () => {
  assert.ok(sectionOf('## When your own context fills'), 'no pilot prose file holds the section');

  const pilot = fs.readFileSync(path.join(ROOT, 'agents', 'pilot.md'), 'utf8');
  assert.doesNotMatch(pilot, /^## When your own context fills$/m, 'the section still sits in pilot.md');
  const pointers = pilot.split(/\r?\n/).filter((line) => line.includes('skills/pilot-context-full/SKILL.md'));
  assert.equal(pointers.length, 1, 'pilot.md names the step skill on one line');
});

test('steps 1-3 live in the planning step skill', () => {
  const skill = fs.readFileSync(path.join(ROOT, 'skills', 'pilot-planning', 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  const pilot = fs.readFileSync(path.join(ROOT, 'agents', 'pilot.md'), 'utf8').replace(/\r\n/g, '\n');
  for (const heading of ['### 1. Problem and spec, with the user', '### 2. Research and the architecture artefact, AFK', '### 3. Grilling, with the user']) {
    assert.ok(sectionOf(heading), `${heading} has no body in the pilot prose`);
    assert.ok(skill.split('\n').includes(heading), `${heading} is not in skills/pilot-planning/SKILL.md`);
  }
  assert.doesNotMatch(pilot, /^### [123]\. /m, 'a planning step still sits in pilot.md');
  const pointers = pilot.split('\n').filter((line) => line.includes('skills/pilot-planning/SKILL.md'));
  assert.equal(pointers.length, 1, 'pilot.md names the planning skill on one line');
});

test('steps 4-5, 7-9 and the analyst routing live in their step skills', () => {
  const pilot = fs.readFileSync(path.join(ROOT, 'agents', 'pilot.md'), 'utf8').replace(/\r\n/g, '\n');
  const moved = {
    'pilot-slices': ['### 4. Implement per slice, AFK', '### 5. Integrate the slice, AFK'],
    'pilot-concluding': ['### 7. Feature-level principles review and fix round, once, AFK', "### 8. Feature QA and the user's procedure, AFK to start", '### 9. Gate 2 and ready'],
    'pilot-problems': ['## A problem goes to the analyst'],
  };
  for (const [name, headings] of Object.entries(moved)) {
    const file = path.join(ROOT, 'skills', name, 'SKILL.md');
    assert.ok(fs.existsSync(file), `skills/${name}/SKILL.md is missing`);
    const skill = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
    for (const heading of headings) {
      assert.ok(sectionOf(heading), `${heading} has no body in the pilot prose`);
      assert.ok(skill.includes(heading), `${heading} is not in skills/${name}/SKILL.md`);
      assert.ok(!pilot.split('\n').includes(heading), `${heading} still sits in pilot.md`);
    }
    const pointers = pilot.split('\n').filter((line) => line.includes(`skills/${name}/SKILL.md`));
    assert.equal(pointers.length, 1, `pilot.md names skills/${name} on one line`);
  }
});
