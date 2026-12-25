/**
 * S1 of landing-fixes: pilot's own edits come after the tests, in a clean worktree at the tested
 * commit (spec 1, 2, 10; L3-L6). A stopped landing keeps no ADR number, so its retry takes a free
 * one, and nothing the suite left behind is pushed.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { countGit } from './lib/count-git.mjs';
import { fakeGh, git, mainSays, passing } from './lib/land-repos.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { mergeIntoPilot } = await import('../sync.mjs');
const { afterGreen } = await import('../land-adr.mjs');
const { renderIndex } = await import('../adr-index.mjs');

const adr = (title) => `---\nstatus: proposed\ndate: 2026-12-26\ntags: [x]\nsupersedes: []\nsuperseded_by: []\npaths: []\n---\n# ${title}\n\nWe decided ${title}.\n`;
const red = 'node -e "process.exit(1)"';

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
    { branch: 'feat/a', from: 'pilot', files: { 'shared.txt': 'a\n', 'docs/adr/NNNN-a.md': adr('a'), 'a.txt': 'see ADR NNNN\n' }, message: 'a' },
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

/** A's conflict, resolved in its kept folder: the state a lander hands back. Answers the folder. */
function resolved({ dir, a }) {
  assert.equal(land(a).code, 3);
  const kept = path.join(dir, 'a-land-a');
  fs.writeFileSync(path.join(kept, 'shared.txt'), 'both\n');
  git(kept, 'commit', '-q', '-a', '--no-edit');
  return kept;
}

test('a retry after the number was taken lands with the next one', (t) => {
  const { origin, a, b, ...rest } = repos(t);
  resolved({ a, ...rest });
  assert.equal(land(a, red).code, 1);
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
  const { origin, a, ...rest } = repos(t);
  resolved({ a, ...rest });
  assert.equal(land(a, red).code, 1);

  const { code, out } = land(a);

  assert.equal(code, 0, out);
  assert.deepEqual(adrs(origin), ['0167-base.md', '0168-a.md']);
});

test('a killed run leaves no number', (t) => {
  const { dir, a, ...rest } = repos(t);
  const kept = resolved({ dir, a, ...rest });
  const seen = path.join(dir, 'seen');

  land(a, suite(dir, `fs.writeFileSync(${JSON.stringify(seen)}, fs.readdirSync('docs/adr').join(' ')); process.exit(1);`));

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
