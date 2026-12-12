/**
 * QA's prompt: lints that stay (QA preloads neither browser checklist, browser QA
 * drops the standing Web Vitals and breakpoint checks) and the measured share of
 * QA's own prompt. The sentences QA's prompt carries are not pinned here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const frontmatterSkills = (source) => {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? '';
  return /^skills:\s*\[?([^\]\r\n]*)\]?/m.exec(front)?.[1] ?? '';
};

test('QA preloads neither browser checklist, and the taste checklist carries no Playwright config', () => {
  const preloaded = frontmatterSkills(read('agents/pilot-qa.md'));
  // lint: pilot-qa's skills: field is an empty list
  assert.match(read('agents/pilot-qa.md'), /^skills:\s*\[\s*\]\s*$/m, 'pilot-qa skills: is not an empty list');
  assert.doesNotMatch(preloaded, /browser-qa/, 'pilot-qa still preloads browser-qa');
  assert.doesNotMatch(preloaded, /design-review/, 'pilot-qa still preloads design-review');
  // lint: design-review carries prompt content only, never Playwright tool config (L12)
  assert.doesNotMatch(read('skills/design-review/SKILL.md'), /playwright/i, 'L12: prompt content only, never its Playwright tool config');
});

test('QA never calls a checklist preloaded', () => {
  // lint: no sentence in QA's prompt calls browser-qa or design-review preloaded
  assert.doesNotMatch(read('agents/pilot-qa.md'), /preloaded `(browser-qa|design-review)`/, 'a sentence still calls a checklist preloaded');
});

test('browser QA drops Core Web Vitals and the breakpoint sweep as standing checks', () => {
  const browser = read('skills/browser-qa/SKILL.md');
  // lint: browser-qa carries no Web Vitals threshold and no three-breakpoint sweep
  assert.doesNotMatch(browser, /LCP|INP|CLS/, 'Core Web Vitals thresholds are still a standing check');
  assert.doesNotMatch(browser, /375px, 768px/, 'the three-breakpoint sweep is still a standing check');
});

// pilot-qa's own share, in tokens. History: ADR 0251; a raise's reason: its commit (git log -L '/own <= /,+1:scripts/test/qa-preview.test.mjs').
test('QA\'s own share of its prompt stays at or under 5610.25 tokens, with the checklists loaded on demand', async (t) => {
  const { measure } = await import('../measure-prompt.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-share-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const rows = await measure({ root: ROOT, home });
  const qa = rows.find((row) => row.agent === 'pilot-qa');
  const own = (qa.definition + qa.skills + qa.tools) / 4;
  assert.ok(own <= 5610.25,`pilot-qa's own share is ${own} tokens`);
});
