/**
 * The CI gate (main-never-red spec 2; L4, L5, L8; mac-linux spec 1, L7, L10): `.github/workflows/gate.yml`
 * runs the project's full gate on `ubuntu-latest` for every non-draft PR and every push to `main`, and on
 * macOS and Windows too for a PR labelled `all-os`, the weekly schedule, a dispatch, or any PR once the
 * repository is public, with a read-only token and no secret. These pins read its text and evaluate its
 * expressions against an event, so rewording or reordering its keys keeps them green; only the four run
 * steps are pinned in order.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW = path.join(ROOT, '.github', 'workflows', 'gate.yml');

/** The workflow file's text, line endings normalised. */
export function workflowText() {
  return fs.readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n');
}

/** The non-blank lines of `text`, YAML comments dropped. */
function lines(text) {
  return text
    .split('\n')
    .map((line) => line.replace(/\s+#.*$/, ''))
    .filter((line) => line.trim() && !line.trim().startsWith('#'));
}

/** `text` without its comments and blank lines, so a comment can neither pass nor fail a pin. */
const code = (text) => lines(text).join('\n');

/** The first `key:` line at any depth: its inline value, then the lines nested under it. */
function block(text, key) {
  const all = lines(text);
  const at = all.findIndex((line) => new RegExp(`^\\s*(- )?['"]?${key}['"]?:`).test(line));
  assert.ok(at >= 0, `no "${key}:" key`);
  const indent = all[at].search(/\S/);
  const body = [all[at].replace(/^[^:]*:\s*/, '')];
  for (const line of all.slice(at + 1)) {
    if (line.search(/\S/) <= indent) break;
    body.push(line);
  }
  return body.join('\n');
}

/** Every value of `key:` anywhere in `text`, unquoted. */
function values(text, key) {
  return lines(text)
    .map((line) => line.match(new RegExp(`^\\s*(?:- )?${key}:\\s*(.*)$`)))
    .filter(Boolean)
    .map((match) => match[1].replace(/^(['"])(.*)\1$/, '$2').trim());
}

/** Whether a `branches:` value, flow or block form, names `main`. */
const namesMain = (branches) => /(^|[\s[,'"-])main($|[\s\],'"])/.test(branches);

/**
 * Evaluates one GitHub Actions expression (`${{ }}` optional) against `context`: paths with `.*.`,
 * string, boolean and null literals, `!`, `==`, `!=`, `&&`, `||` (returning an operand, as Actions
 * does), parentheses, `contains` and `fromJSON`. Enough for the job's `if`, `runs-on` and matrix.
 */
function evaluate(source, context) {
  const tokens = source.replace(/^\s*\$\{\{|\}\}\s*$/g, '')
    .match(/'(?:[^']|'')*'|&&|\|\||[=!]=|[!(),]|[\w.*-]+/g);
  let at = 0;
  const peek = () => tokens[at];
  const take = (expected) => {
    const token = tokens[at++];
    if (expected !== undefined) assert.equal(token, expected, `expression: ${source}`);
    return token;
  };
  const lookup = (path) => path.split('.').reduce((value, key) => {
    if (value == null) return null;
    if (key === '*') return Array.isArray(value) ? value : Object.values(value);
    return Array.isArray(value) ? value.map((item) => item?.[key]) : value[key] ?? null;
  }, context);
  const functions = {
    contains: (haystack, needle) => (Array.isArray(haystack) || typeof haystack === 'string') && haystack.includes(needle),
    // Actions compares without case.
    endsWith: (text, suffix) => String(text ?? '').toLowerCase().endsWith(String(suffix ?? '').toLowerCase()),
    startsWith: (text, prefix) => String(text ?? '').toLowerCase().startsWith(String(prefix ?? '').toLowerCase()),
    fromJSON: (json) => JSON.parse(json),
  };
  function primary() {
    const token = take();
    if (token === '!') return !primary();
    if (token === '(') { const value = or(); take(')'); return value; }
    if (token.startsWith("'")) return token.slice(1, -1).replace(/''/g, "'");
    if (['true', 'false', 'null'].includes(token)) return JSON.parse(token);
    if (peek() === '(') {
      take('(');
      const args = [or()];
      while (peek() === ',') { take(','); args.push(or()); }
      take(')');
      assert.ok(functions[token], `unknown function ${token}`);
      return functions[token](...args);
    }
    return lookup(token);
  }
  function equality() {
    let value = primary();
    while (peek() === '==' || peek() === '!=') value = (take() === '==') === (value === primary());
    return value;
  }
  function and() { let value = equality(); while (peek() === '&&') { take(); const right = equality(); value = value && right; } return value; }
  function or() { let value = and(); while (peek() === '||') { take(); const right = and(); value = value || right; } return value; }
  const value = or();
  assert.equal(at, tokens.length, `unparsed tail in: ${source}`);
  return value;
}

/** The context of one event: `event` is a name, `pr` a pull request's `draft`, `labels` and base branch. */
function event(name, { draft = false, labels = [], isPrivate = true, baseRef = 'main' } = {}) {
  const pullRequest = name === 'pull_request' ? { draft, labels: labels.map((label) => ({ name: label })) } : undefined;
  const base = name === 'pull_request' ? baseRef : '';
  return { github: { event_name: name, base_ref: base, event: { pull_request: pullRequest, repository: { private: isPrivate } } } };
}

/** The OSes the workflow starts a gate job on for `context`, from every gate job's `if`, `runs-on` and matrix. */
function osesFor(context) {
  const jobs = block(workflowText(), 'jobs');
  const names = lines(jobs).filter((line) => /^ {2}[\w-]+:/.test(line)).map((line) => line.trim().slice(0, -1));
  // `floor` is the suite on the oldest Node, pinned by its own test below; every other job is a gate job.
  return names.filter((name) => name !== 'floor').flatMap((name) => {
    const job = block(jobs, name);
    const condition = values(job, 'if')[0];
    if (condition !== undefined && !evaluate(condition, context)) return [];
    const runsOn = values(job, 'runs-on')[0];
    if (!/matrix\.os/.test(runsOn)) return [evaluate(`'${runsOn}'`, context)];
    const os = values(block(job, 'strategy'), 'os')[0];
    return os.startsWith('${{') ? evaluate(os, context) : JSON.parse(os.replace(/([\w-]+)/g, '"$1"'));
  }).sort();
}

const THREE = ['macos-latest', 'ubuntu-latest', 'windows-latest'];

test('the gate job runs on three OSes without failing fast', () => {
  const strategy = block(block(workflowText(), 'gate'), 'strategy');
  assert.equal(values(strategy, 'fail-fast')[0], 'false');
  for (const os of THREE) assert.match(values(strategy, 'os')[0], new RegExp(os), `the matrix lists ${os}`);
  assert.deepEqual(osesFor(event('workflow_dispatch')), THREE);
});

test('macos and windows run on every PR when public, else only on the label, the schedule or a dispatch', () => {
  assert.deepEqual(osesFor(event('pull_request', { isPrivate: false })), THREE, 'a public PR');
  assert.deepEqual(osesFor(event('pull_request', { labels: ['all-os'] })), THREE, 'a labelled PR');
  assert.deepEqual(osesFor(event('pull_request', { draft: true, labels: ['docs', 'all-os'] })), THREE, 'a labelled draft');
  assert.deepEqual(osesFor(event('schedule')), THREE, 'the schedule');
  assert.deepEqual(osesFor(event('workflow_dispatch')), THREE, 'a dispatch');
  assert.deepEqual(osesFor(event('pull_request', { labels: ['docs'] })), ['ubuntu-latest'], 'an unlabelled private PR');
  assert.deepEqual(osesFor(event('push')), ['ubuntu-latest'], 'a push to main');
  assert.deepEqual(osesFor(event('push', { isPrivate: false })), ['ubuntu-latest'], 'a public push to main');
  const on = block(workflowText(), 'on');
  assert.match(block(block(on, 'schedule'), 'cron'), /^'?\S+ \S+ \S+ \S+ \S+'?$/, 'a cron schedule');
  assert.match(on, /^\s*workflow_dispatch:/m, 'a dispatch trigger');
});

test('ubuntu keeps main-never-red\'s triggers', () => {
  const text = workflowText();
  const on = block(text, 'on');
  const pullRequest = block(on, 'pull_request');
  assert.ok(namesMain(block(pullRequest, 'branches')), 'pull_request names main');
  assert.match(block(pullRequest, 'branches'), /['"]feat\/\*\*['"]/, 'a slice PR into a feature branch (A3)');
  assert.ok(namesMain(block(block(on, 'push'), 'branches')), 'push names main');
  assert.doesNotMatch(block(block(on, 'push'), 'branches'), /feat/, 'push stays on main and pilot, never feat');
  const types = block(pullRequest, 'types');
  for (const type of ['opened', 'synchronize', 'reopened', 'ready_for_review', 'labeled']) {
    assert.match(types, new RegExp(`\\b${type}\\b`), `pull_request types include ${type}`);
  }
  assert.ok(osesFor(event('pull_request')).includes('ubuntu-latest'), 'a non-draft PR');
  assert.ok(osesFor(event('push')).includes('ubuntu-latest'), 'a push to main');
  assert.deepEqual(osesFor(event('pull_request', { draft: true, labels: ['docs'], baseRef: 'feat/x' })), [], 'a draft slice PR without the label');
  // cheap-suite A2: a draft PR to main runs Gate too, so the landing has a run to read its proof from.
  assert.deepEqual(osesFor(event('pull_request', { draft: true, isPrivate: false })), THREE, 'a public draft to main');
  for (const trigger of ['pull_request_target', 'issue_comment', 'workflow_run']) {
    assert.doesNotMatch(code(text), new RegExp(`\\b${trigger}\\b`), `no ${trigger}`);
  }
});

// user-pilot-branch L11: the pilot branch is `<login>-pilot`, so the triggers and the draft rule follow the suffix.
test('a PR to a pilot branch runs the gate', () => {
  const on = block(workflowText(), 'on');
  for (const trigger of ['pull_request', 'push']) {
    assert.match(block(block(on, trigger), 'branches'), /['"]\*-pilot['"]/, `${trigger} names '*-pilot' (L6, L11)`);
  }
  assert.deepEqual(osesFor(event('pull_request', { baseRef: 'hazzardrust-pilot', isPrivate: false })), THREE, 'a public PR to a pilot branch');
});

test('a draft PR to a pilot branch runs the gate', () => {
  assert.deepEqual(osesFor(event('pull_request', { draft: true, baseRef: 'hazzardrust-pilot', isPrivate: false })), THREE, 'a public draft to a pilot branch');
  assert.deepEqual(osesFor(event('pull_request', { draft: true, baseRef: 'hazzardrust-pilot' })), ['ubuntu-latest'], 'a private draft to a pilot branch');
  assert.deepEqual(osesFor(event('pull_request', { draft: true, baseRef: 'pilots' })), [], 'a draft to a branch that only ends in pilot skips');
  assert.deepEqual(osesFor(event('pull_request', { draft: true, baseRef: 'feat/x', isPrivate: false })), [], 'a draft slice PR still skips');
});

// user-pilot-branch A6 (added): until a repository moves, the legacy `pilot` branch stays a trigger.
test('a draft PR to the legacy pilot branch runs the gate until the move', () => {
  assert.deepEqual(osesFor(event('pull_request', { draft: true, baseRef: 'pilot', isPrivate: false })), THREE, 'a public draft to pilot');
  assert.deepEqual(osesFor(event('pull_request', { draft: true, baseRef: 'pilot' })), ['ubuntu-latest'], 'a private draft to pilot');
  const on = block(workflowText(), 'on');
  for (const trigger of ['pull_request', 'push']) {
    assert.match(block(block(on, trigger), 'branches'), /(^|[\s[,])pilot($|[\s\],])/, `${trigger} names pilot (A6)`);
  }
});

test('the gate workflow cancels a superseded run', () => {
  const text = workflowText();
  const concurrency = block(text, 'concurrency');
  assert.match(concurrency, /group:\s*['"]?[\w-]*\$\{\{\s*github\.ref\s*\}\}/, 'one group per ref');
  assert.match(concurrency, /cancel-in-progress:\s*\$\{\{\s*github\.event_name\s*==\s*'pull_request'\s*\}\}/);
});

test('the gate workflow runs the full gate', () => {
  const text = block(workflowText(), 'gate');
  assert.deepEqual(values(text, 'run'), [
    'npm ci',
    'node scripts/vocabulary.mjs check',
    `echo "$RULE" | sudo tee /etc/polkit-1/rules.d/49-pilot-ci-inhibit.rules && echo PILOT_REQUIRE_LINUX_HOLDER=1 >> "$GITHUB_ENV"`,
    'npm test',
    'node scripts/check-references.mjs',
    'node scripts/check-provenance.mjs agents/ skills/ rules/',
    'node scripts/rune-pin.mjs check',
    `echo "::notice title=tested-tree::$(git rev-parse 'HEAD^{tree}')"`,
  ]);
  assert.doesNotMatch(code(workflowText()), /continue-on-error/);
  // stay-awake S5: ubuntu's logind grant, which no other OS needs; rune-polish L7: the pin check, on a PR into main alone.
  assert.deepEqual(
    values(text, 'if').slice(1),
    ["runner.os == 'Linux'", "github.event_name == 'pull_request' && github.base_ref == 'main'"],
    'no other step-level if skips a step',
  );
});

test('no job gains a write permission or a secret', () => {
  const text = workflowText();
  const grants = lines(text).filter((line) => /^\s*permissions:/.test(line));
  assert.equal(grants.length, 1, 'one permissions block');
  const granted = block(text, 'permissions').split('\n').map((line) => line.trim()).filter(Boolean);
  assert.deepEqual(granted, ['contents: read']);
  assert.doesNotMatch(code(text), /\bsecrets\b/);
});

// smaller-start-prompt spec 19: drafting slices into a feature branch runs no Rust CI.
test('a draft into feat skips the rune job', () => {
  const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8').replace(/\r\n/g, '\n');
  const condition = values(block(block(ci, 'jobs'), 'rune-deck'), 'if')[0];
  assert.ok(condition, 'the rune-deck job has an if');
  const runs = (options) => Boolean(evaluate(condition, event('pull_request', options)));
  assert.equal(runs({ draft: true, baseRef: 'feat/x' }), false, 'a draft into feat/x');
  assert.equal(runs({ draft: true, baseRef: 'hazzardrust-pilot' }), true, 'a draft into the pilot branch');
  assert.equal(runs({ baseRef: 'feat/x' }), true, 'a ready PR into feat/x');
  assert.equal(Boolean(evaluate(condition, event('push'))), true, 'a push to main');
});

test('the gate workflow checks out whole history', () => {
  const depths = [...code(workflowText()).matchAll(/fetch-depth:\s*['"]?(\w+)/g)].map((match) => match[1]);
  assert.deepEqual(depths, ['0', '0']);
});

// deck-in-memory spec 11: the floor job runs the suite on the oldest Node the package admits, whenever the gate does.
test('the suite also runs on the oldest Node package.json admits', () => {
  const jobs = block(workflowText(), 'jobs');
  const floor = block(jobs, 'floor');
  const engines = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).engines.node;
  assert.equal(`>=${values(floor, 'node-version')[0]}`, engines);
  assert.equal(values(floor, 'if')[0], values(block(jobs, 'gate'), 'if')[0], 'the gate job\'s own condition');
  assert.equal(values(floor, 'runs-on')[0], 'ubuntu-latest');
  assert.deepEqual(values(floor, 'run'), ['npm ci', 'npm test']);
});
