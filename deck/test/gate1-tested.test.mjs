/**
 * The deck refuses a gate1 whose sha's tree has no green test run since its base (red-tip-fix spec 5;
 * L8, L9): the ledger row is the one `pilot test` itself writes, in a real clone of a local bare origin,
 * and the test command is read off the sha's own files. Nothing reaches GitHub or fetches.
 */

import './no-open.mjs';
import { GIT_SLOW_MS, gitFixture } from '../../scripts/test/lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { testCli } from '../../scripts/test-cli.mjs';
import { KIND_GATE1 } from '../items.mjs';
import { assertTested } from '../lineage.mjs';
import { DeckRefusal, listItems, postItem, resolveItem } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';
import { plan } from './lib/plan-fixture.mjs';

const { callTool } = await import('../server.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const ARTEFACT = 'docs/design/x/architecture.md';
// The selection `pilot test --since` runs: green, and quick; `--` hands npm's `--since=<sha>` to the script, not to node.
const PACKAGE = `${JSON.stringify({ name: 'x', private: true, scripts: { test: 'node -e 0', 'pilot:test-since': 'node -e 0 --' } })}\n`;
const FULL_PACKAGE = `${JSON.stringify({ name: 'x', private: true, scripts: { test: 'node -e 0' } })}\n`;

/** A clone on `design/x`, one docs commit off `pilot`, which holds a package.json unless `npm` is false; `full`, one with no `pilot:test-since`; `none`, one with no script at all. */
function scratch(t, { npm = true } = {}) {
  return gitFixture(t, `gate1-tested:scratch:${npm}`, (root) => {
    const origin = path.join(root, 'origin.git');
    const work = path.join(root, 'work');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'clone', '-q', origin, work);
    const commit = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
      fs.writeFileSync(path.join(work, file), text);
      git(work, 'add', file);
      git(work, 'commit', '-q', '-m', file);
    };
    commit(npm ? 'package.json' : 'a.txt', npm === 'none' ? '{"name":"x","private":true}\n' : npm === 'full' ? FULL_PACKAGE : npm ? PACKAGE : 'base\n');
    git(work, 'push', '-q', 'origin', 'HEAD:pilot');
    git(work, 'checkout', '-q', '-b', 'design/x');
    commit(ARTEFACT, plan());
    return { work, sha: git(work, 'rev-parse', 'HEAD') };
  });
}

/** An empty home of the test's own, so the ledger read and written is never the user's. */
function home(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate1-tested-home-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Posts a gate1 for `design/x` at `sha` through `callTool`, its red ticket put first, reading the ledger under `ledgerHome`. */
function postGate1(repo, sha, ledgerHome) {
  const evidence = withTicket({ artefact: ARTEFACT, sha, locked: 1, slices: '| S1 |' }, repo);
  resolveItem(postItem({ kind: 'question', title: 'Merge?', body: 'None.', repo, ticket: evidence.ticket, author: 'pilot:pilot-architect' }).id, 'merged nothing', 'pilot:pilot-architect');
  return callTool('deck_post', { kind: KIND_GATE1, title: 'Gate 1', body: 'The design.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices', repo, ...evidence, branch: 'design/x' }, { lineageTimeout: GIT_SLOW_MS, ledgerHome });
}

const gate1s = () => listItems().filter((item) => item.kind === KIND_GATE1);
const refused = (...parts) => (error) => error instanceof DeckRefusal && parts.every((part) => error.message.includes(part));

test('an untested plan is refused', (t) => {
  tempDeck(t);
  const { work, sha } = scratch(t);
  const ledger = home(t);
  assert.throws(
    () => assertTested(work, sha, { base: 'pilot', home: ledger, timeout: GIT_SLOW_MS }),
    refused(`a gate1's sha ${sha.slice(0, 7)} has no green test run of its tree since pilot`, 'run pilot test --since origin/pilot in the design worktree'),
  );
  assert.throws(() => postGate1(work, sha, ledger), refused(sha.slice(0, 7), 'no green test run'));
  assert.equal(gate1s().length, 0, 'no gate1 stored');
});

test('a tested plan posts', (t) => {
  tempDeck(t);
  const { work, sha } = scratch(t);
  const ledger = home(t);
  const printed = [];
  assert.equal(testCli(['--as', 'pilot-architect', '--since', 'origin/pilot'], { cwd: work, home: ledger, print: (line) => printed.push(line) }), 0, printed.join('\n'));
  const line = `tests reused: pilot-architect ${sha.slice(0, 7)} (same code)`;
  assert.equal(assertTested(work, sha, { base: 'pilot', home: ledger, timeout: GIT_SLOW_MS }), line);
  assert.match(postGate1(work, sha, ledger).content[0].text, new RegExp(`^Posted itm_.* ${line.replace(/[()]/g, '\\$&')}\\.$`));
  assert.equal(gate1s().length, 1);
});

test('a green run since another base proves nothing', (t) => {
  const { work, sha } = scratch(t);
  const ledger = home(t);
  assert.equal(testCli(['--since', 'HEAD'], { cwd: work, home: ledger, print: () => {} }), 0);
  assert.throws(() => assertTested(work, sha, { base: 'pilot', home: ledger, timeout: GIT_SLOW_MS }), refused('no green test run'));
});

test('a repo with no test command posts', (t) => {
  tempDeck(t);
  const { work, sha } = scratch(t, { npm: false });
  const ledger = home(t);
  assert.equal(assertTested(work, sha, { base: 'pilot', home: ledger, timeout: GIT_SLOW_MS }), undefined);
  assert.match(postGate1(work, sha, ledger).content[0].text, /^Posted itm_/);
});

test('a package.json with no test script posts, whatever the folder holds since', (t) => {
  tempDeck(t);
  const { work, sha } = scratch(t, { npm: 'none' });
  fs.writeFileSync(path.join(work, 'package.json'), PACKAGE);
  assert.match(postGate1(work, sha, home(t)).content[0].text, /^Posted itm_/);
});

test('a full run proves a repo whose package.json has no selection', (t) => {
  const { work, sha } = scratch(t, { npm: 'full' });
  const ledger = home(t);
  assert.throws(() => assertTested(work, sha, { base: 'pilot', home: ledger, timeout: GIT_SLOW_MS }), refused('no green test run'));
  assert.equal(testCli(['--since', 'origin/pilot'], { cwd: work, home: ledger, print: () => {} }), 0);
  assert.match(assertTested(work, sha, { base: 'pilot', home: ledger, timeout: GIT_SLOW_MS }), /^tests reused: cli /);
});

test("a repo's own pilot.test is the command its run is asked for", (t) => {
  const { work, sha } = scratch(t, { npm: false });
  git(work, 'config', 'pilot.test', 'node -e 0');
  const ledger = home(t);
  assert.throws(() => assertTested(work, sha, { base: 'pilot', home: ledger, timeout: GIT_SLOW_MS }), refused('no green test run'));
  assert.equal(testCli(['--since', 'origin/pilot'], { cwd: work, home: ledger, print: () => {} }), 0);
  assert.match(assertTested(work, sha, { base: 'pilot', home: ledger, timeout: GIT_SLOW_MS }), /^tests reused: cli /);
});

test('a sha the repo does not hold is refused by name', (t) => {
  const { work } = scratch(t);
  assert.throws(() => assertTested(work, 'abcdef1', { base: 'pilot', home: home(t), timeout: GIT_SLOW_MS }), refused('abcdef1', 'names no commit'));
});

test("a gate1's test check keeps the deadline", (t) => {
  const { work, sha } = scratch(t);
  assert.throws(() => assertTested(work, sha, { base: 'pilot', home: home(t), timeout: 0 }), refused('within 5 s'));
});
