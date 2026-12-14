/**
 * The security reviewer installs nothing: a reviewer spawned on any repo must not run a
 * command that downloads a package. `npx eslint . --plugin security` fetched eslint and
 * a plugin on repos that had neither, so it is cut, and `npm audit` runs only when the
 * diff touches an npm manifest or lockfile, an npm lockfile exists and no repository `.npmrc` does.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const AGENT = read('agents/security-reviewer.md');

test('the security reviewer runs no npx', () => {
  // lint: no fetch-and-run command in the body; the header is excluded
  const body = AGENT.split('\n-->\n')[1];
  assert.ok(body, 'the header closes');
  assert.doesNotMatch(body, /\b(npx|bunx|pnpm dlx|yarn dlx|npm (exec|install|i)\b)/);
});

test('npm audit needs an npm lockfile and is skipped on a repository .npmrc', () => {
  // lint: the audit's guard; a repository's .npmrc can redirect the registry and send the reviewer's tokens
  const section = /## Analysis Commands\n([\s\S]*?)\n## /.exec(AGENT);
  assert.ok(section, 'agents/security-reviewer.md has an Analysis Commands section');
  assert.match(section[1], /has `package-lock\.json` or `npm-shrinkwrap\.json`/, 'an npm lockfile is required');
  assert.match(section[1], /has an\s+`\.npmrc` anywhere at head, one the diff adds included, run nothing/, 'a repository .npmrc skips the audit');
});

// Spec 6 (S3): agent configuration gets its own checklist, one report row per item.
const configSection = () => {
  const parts = AGENT.split('\n## Agent configuration\n');
  assert.equal(parts.length, 2, 'one ## Agent configuration section');
  return parts[1].split('\n## ')[0];
};

test('the security reviewer carries the agent-configuration checklist', () => {
  // lint: the section and its five checklist items exist
  const s = configSection();
  for (const item of ['Hook commands', 'Permission allow-lists', 'MCP servers and args', 'Secrets', 'Skills that run commands']) {
    assert.ok(s.includes(`\n- **${item}**`), `names ${item}`);
  }
});

// cloudflare-security-audit S1: the diff method replaces the generic checklist; pilot's
// own sections stay, and a field map turns the method's fields into the contract's rows.
const headings = () => AGENT.split('\n').filter((l) => /^#{1,3} /.test(l)).map((l) => l.replace(/^#+ /, ''));
const frontmatter = () => AGENT.split('\n---\n')[0];

test('the reviewer keeps its kept sections and drops the generic checklist', () => {
  // lint: section headings present and absent (architecture.md §3 Comparison)
  const h = headings();
  for (const kept of ['Prompt Defense Baseline', 'Shell', 'Agent configuration', 'Field map']) {
    assert.ok(h.includes(kept), `keeps ## ${kept}`);
  }
  assert.ok(!h.some((x) => /OWASP/i.test(x)), 'no OWASP list');
  assert.ok(!h.some((x) => /Code Pattern/i.test(x)), 'no code pattern section');
  assert.doesNotMatch(AGENT, /^\|\s*Pattern\s*\|\s*Severity\s*\|/m, 'no pattern table');
});

test('the reviewer preloads the diff method and runs on Opus', () => {
  // lint: frontmatter fields (Interface block; L10)
  const fm = frontmatter();
  assert.match(fm, /^skills: \[pilot:code-review, pilot:security-precedents, pilot:security-diff-method\]$/m);
  assert.match(fm, /^model: opus$/m);
});

test('the field map gives every upstream severity a contract severity and names the blocking rule', () => {
  // lint: one table row per upstream severity, each to a contract severity (A3)
  const section = AGENT.split('\n## Field map\n')[1]?.split('\n## ')[0];
  assert.ok(section, 'a ## Field map section');
  for (const [from, to] of [['critical', 'CRITICAL'], ['high', 'HIGH'], ['medium', 'MEDIUM'], ['low', 'LOW']]) {
    assert.match(section, new RegExp(`^\\|\\s*\`${from}\`\\s*\\|\\s*${to}\\b`, 'm'), `${from} maps to ${to}`);
  }
  assert.match(section, /`Verdict: BLOCK`/, 'says when the verdict blocks');
});

test('the checklist runs nothing', () => {
  // lint: no scanner or install command in the checklist
  assert.doesNotMatch(configSection(), /\bnpx\b|npm install|agentshield|semgrep|trufflehog|gitleaks|snyk/i);
});
