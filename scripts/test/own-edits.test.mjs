/**
 * S1 of landing-fixes: pilot's own edits come after the tests, in a clean worktree at the tested
 * commit (spec 1, 2, 10; L3-L6). A stopped landing keeps no ADR number, so its retry takes a free
 * one, and nothing the suite left behind is pushed.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { fakeGh, git, mainSays, passing } from './lib/land-repos.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { mergeIntoPilot } = await import('../sync.mjs');
const { afterGreen } = await import('../land-adr.mjs');
const { ownChecks } = await import('../own-edits.mjs');
const { renderIndex } = await import('../adr-index.mjs');

const adr = (title) => `---\nstatus: proposed\ndate: 2026-12-26\ntags: [x]\nsupersedes: []\nsuperseded_by: []\npaths: []\n---\n# ${title}\n\nWe decided ${title}.\n`;
// Joined, so this file's own landing does not rewrite it as a citation.
const CITES = `see ADR ${'N'.repeat(4)}\n`;

/**
 * Origin's pilot holding ADR 0167 and its generated index, and three features cut from it: `a` and `b` each add
 * `NNNN-<name>.md`, `bare` adds none. Pilot has since changed shared.txt, which only `a` changed too.
 */
function build(dir) {
  const adrs = path.join(dir, 'adrs');
  fs.mkdirSync(adrs);
  fs.writeFileSync(path.join(adrs, '0167-base.md'), adr('the base'));
  const { origin } = seed(dir, [
    { branch: 'main', files: { 'shared.txt': 'one\n' }, message: 'main' },
    { branch: 'pilot', files: { 'docs/adr/0167-base.md': adr('the base'), 'docs/adr/README.md': renderIndex(adrs) }, message: 'adr 0167' },
    { branch: 'feat/a', from: 'pilot', files: { 'shared.txt': 'a\n', 'docs/adr/NNNN-a.md': adr('a'), 'a.txt': CITES }, message: 'a' },
    { branch: 'feat/b', from: 'pilot', files: { 'b.txt': 'b\n', 'docs/adr/NNNN-b.md': adr('b') }, message: 'b' },
    { branch: 'feat/bare', from: 'pilot', files: { 'bare.txt': 'bare\n' }, message: 'bare' },
    { branch: 'pilot', files: { 'shared.txt': 'pilot\n' }, message: 'pilot edits shared' },
  ]);
  const clone = (name) => {
    const work = path.join(dir, name);
    git(dir, 'clone', '-q', '-b', `feat/${name}`, origin, work);
    return work;
  };
  return { dir, origin, a: clone('a'), b: clone('b'), bare: clone('bare') };
}
const repos = (t) => gitFixture(t, 'own-edits', build);

const land = (work, testCommand = passing) => mainSays([], { cwd: work, git: (args) => git(work, ...args), host: fakeGh().host, test: testCommand });
const merge = (work, extra) => mergeIntoPilot({ cwd: work, git: (args) => git(work, ...args), source: git(work, 'rev-parse', 'HEAD'), message: 'Merge it into pilot', test: passing, label: 'it', ...extra });
const files = (origin) => git(origin, 'ls-tree', '-r', '--name-only', 'pilot').split('\n');
const adrs = (origin) => files(origin).filter((f) => /^docs\/adr\/(\d{4}|N{4})-/.test(f)).map((f) => path.basename(f));

/** A test command running `body`, a module's text, in the folder under test, then passing. */
function suite(dir, body) {
  const file = path.join(dir, 'suite.mjs');
  fs.writeFileSync(file, `import { execFileSync } from 'node:child_process';\nimport fs from 'node:fs';\n${body}\nconsole.log('ℹ pass 1'); console.log('ℹ fail 0');\n`);
  return `node "${file}"`;
}

/**
 * `build`, then A stopped as a lander hands it back: its conflict resolved in the folder `kept`, and that
 * folder's suite red once, having written to `seen` what `docs/adr` held while it ran. Built once and copied per test.
 */
const stopped = (t) => gitFixture(t, 'own-edits:stopped', (dir) => {
  const built = build(dir);
  assert.equal(land(built.a).code, 3);
  const kept = path.join(dir, 'a-land-a');
  fs.writeFileSync(path.join(kept, 'shared.txt'), 'both\n');
  git(kept, 'commit', '-q', '-a', '--no-edit');
  const seen = path.join(dir, 'seen');
  assert.equal(land(built.a, suite(dir, `fs.writeFileSync(${JSON.stringify(seen)}, fs.readdirSync('docs/adr').join(' ')); process.exit(1);`)).code, 1);
  return { ...built, kept, seen };
});

test('a retry after the number was taken lands with the next one', (t) => {
  const { origin, a, b } = stopped(t);
  assert.equal(land(b).code, 0);
  assert.deepEqual(adrs(origin), ['0167-base.md', '0168-b.md']);

  const { code, out } = land(a);

  assert.equal(code, 0, out);
  assert.deepEqual(adrs(origin), ['0167-base.md', '0168-b.md', '0169-a.md']);
  assert.equal(git(origin, 'show', 'pilot:a.txt'), 'see ADR 0169');
  assert.equal(git(origin, 'show', 'pilot:shared.txt'), 'both', "the lander's resolution lands");
  assert.match(git(origin, 'show', 'pilot:docs/adr/README.md'), /\| 0168 \|.*\n\| 0169 \|/);
});

test('a free number is kept', (t) => {
  const { origin, a } = stopped(t);

  const { code, out } = land(a);

  assert.equal(code, 0, out);
  assert.deepEqual(adrs(origin), ['0167-base.md', '0168-a.md']);
});

test('a killed run leaves no number', (t) => {
  const { kept, seen } = stopped(t);

  assert.equal(fs.readFileSync(seen, 'utf8'), '0167-base.md NNNN-a.md README.md', 'what a kill during the suite would leave');
  assert.ok(fs.existsSync(path.join(kept, 'docs/adr/NNNN-a.md')), 'and what a red run left');
});

const LEAVINGS = `
fs.writeFileSync('left.txt', 'x');
execFileSync('git', ['add', 'left.txt']);
execFileSync('git', ['commit', '-q', '-m', 'left by the suite']);
fs.writeFileSync('shared.txt', 'edited by the suite');
fs.writeFileSync('docs/adr/0900-x.md', 'x');`;

for (const [run, extra] of [['a run on the pilot branch', {}], ['a main-cut run', { afterGreen }]]) {
  test(`nothing the suite left is pushed: ${run}`, (t) => {
    const { dir, origin, b } = repos(t);

    const { adr: numbered } = merge(b, { test: suite(dir, LEAVINGS), ...extra });

    assert.deepEqual(numbered, { from: 'NNNN-b', to: '0168' });
    assert.deepEqual(files(origin), ['b.txt', 'docs/adr/0167-base.md', 'docs/adr/0168-b.md', 'docs/adr/README.md', 'shared.txt']);
    assert.equal(git(origin, 'show', 'pilot:shared.txt'), 'pilot');
  });
}

test('the pilot branch moving renumbers', (t) => {
  const { dir, origin, b, bare } = repos(t);
  const runs = path.join(dir, 'runs');
  // The first run lands an ADR 0168 on pilot from another clone.
  const taker = suite(dir, `
fs.appendFileSync(${JSON.stringify(runs)}, 'x');
if (fs.readFileSync(${JSON.stringify(runs)}, 'utf8') === 'x') {
  const at = (...args) => execFileSync('git', args, { cwd: ${JSON.stringify(bare)} });
  at('checkout', '-q', '-B', 'taker', 'origin/pilot');
  fs.writeFileSync(${JSON.stringify(path.join(bare, 'docs/adr/0168-other.md'))}, ${JSON.stringify(adr('other'))});
  at('add', '.');
  at('commit', '-q', '-m', 'adr 0168');
  at('push', '-q', 'origin', 'taker:pilot');
}`);

  const { code, out } = land(b, taker);

  assert.equal(code, 0, out);
  assert.match(out, /pilot moved/);
  assert.equal(fs.readFileSync(runs, 'utf8'), 'xx', 'tested again on the new tip');
  assert.deepEqual(adrs(origin), ['0167-base.md', '0168-other.md', '0169-b.md']);
});

test('a broken edit is refused', (t) => {
  const { origin, b } = repos(t);
  const tip = git(origin, 'rev-parse', 'pilot');
  const second = (dir) => {
    fs.renameSync(path.join(dir, 'docs/adr/NNNN-b.md'), path.join(dir, 'docs/adr/0168-b.md'));
    fs.writeFileSync(path.join(dir, 'docs/adr/0168-twice.md'), adr('twice'));
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '--amend', '--no-edit');
  };

  assert.throws(
    () => merge(b, { afterGreen: second }),
    { message: "NOT synced: pilot's own edits broke a check: ADR 0168 is used by 0168-b.md and 0168-twice.md; nothing pushed" },
  );

  assert.equal(git(origin, 'rev-parse', 'pilot'), tip);
  assert.equal(git(b, 'worktree', 'list').split('\n').length, 1, 'no worktree is left');
});

test('a main-cut run whose number breaks a check pushes nothing, feat included', (t) => {
  const { origin, b } = repos(t);
  // Front matter is read only once the ADR is numbered, so the tested commit had no such problem.
  fs.writeFileSync(path.join(b, 'docs/adr/NNNN-b.md'), adr('b').replace('status: proposed', 'status: maybe'));
  git(b, 'commit', '-q', '-a', '-m', 'a bad status');
  const before = git(origin, 'for-each-ref');

  assert.throws(() => merge(b, { afterGreen }), /pilot's own edits broke a check: 0168 has status "maybe"/);

  assert.equal(git(origin, 'for-each-ref'), before);
});

for (const [run, extra] of [['a run on the pilot branch', {}], ['a main-cut run', { afterGreen }]]) {
  test(`personal text a commit hook adds to the numbered commit is not pushed: ${run}`, (t) => {
    const { dir, origin, b } = repos(t);
    const before = git(origin, 'for-each-ref');
    // As a package's own install step does: the tested merge was made before the hook was there.
    const hook = `#!/bin/sh\necho "from ${['C:', 'Users', 'marwick', 'notes'].join('/')}" >> "$1"\n`;
    const hooked = suite(dir, `fs.writeFileSync(${JSON.stringify(path.join(b, '.git/hooks/commit-msg'))}, ${JSON.stringify(hook)}, { mode: 0o755 });`);

    assert.throws(() => merge(b, { test: hooked, ...extra }), /personal text in what it pushes: commit [0-9a-f]{8}:\d+ user folder/);

    assert.equal(git(origin, 'for-each-ref'), before);
  });
}

test('two placeholders are refused before the suite runs', (t) => {
  const { dir, b } = repos(t);
  fs.writeFileSync(path.join(b, 'docs/adr/NNNN-c.md'), adr('c'));
  git(b, 'add', '.');
  git(b, 'commit', '-q', '-m', 'a second record');
  const ran = path.join(dir, 'ran');

  assert.throws(
    () => merge(b, { test: suite(dir, `fs.writeFileSync(${JSON.stringify(ran)}, '');`) }),
    /^Error: NOT synced: two placeholder ADRs: NNNN-b\.md, NNNN-c\.md; one per feature; nothing pushed$/,
  );

  assert.ok(!fs.existsSync(ran));
});

test('ownChecks answers only what the tested commit did not have', (t) => {
  const { b } = repos(t);
  assert.deepEqual(ownChecks(b, []), []);
  fs.writeFileSync(path.join(b, 'GLOSSARY.md'), '**Record**:\nKept in docs/adr/NNNN-b.md.\n');
  const before = ownChecks(b, []);
  assert.deepEqual(before, ['GLOSSARY.md: Record names a path']);

  fs.writeFileSync(path.join(b, 'GLOSSARY.md'), '**Record**:\nKept in docs/adr/0168-b.md.\n');
  assert.deepEqual(ownChecks(b, before), [], 'the same problem under the new number');

  fs.writeFileSync(path.join(b, 'docs/adr/0167-again.md'), adr('again'));
  assert.deepEqual(ownChecks(b, before), ['ADR 0167 is used by 0167-again.md and 0167-base.md']);

  fs.writeFileSync(path.join(b, 'docs/adr/README.md'), 'written by hand\n');
  assert.deepEqual(ownChecks(b, before), [], 'a hand-written index is not ours to judge');
});

test('no edit, no worktree', (t) => {
  const { dir, origin, bare } = repos(t);
  const tested = path.join(dir, 'tested');
  // The suite leaves a placeholder file: read from the folder, it would be numbered.
  const run = suite(dir, `
fs.writeFileSync(${JSON.stringify(tested)}, execFileSync('git', ['rev-parse', 'HEAD']));
fs.writeFileSync('docs/adr/NNNN-stray.md', 'x');`);
  const called = [];

  const landed = merge(bare, { test: run, afterGreen: (at) => called.push(at) });

  assert.deepEqual(called, []);
  assert.equal(landed.adr, null);
  assert.equal(landed.sha, fs.readFileSync(tested, 'utf8').trim());
  assert.equal(git(origin, 'rev-parse', 'pilot'), landed.sha);
});
