import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { main, pairs, reviewFor } from '../reviewers.mjs';

const RULES = fileURLToPath(new URL('../../rules', import.meta.url));
const NEW = 'pilot:language-reviewer';
const TS = 'pilot:typescript-reviewer';
const SIX = [TS, 'pilot:react-reviewer', 'pilot:python-reviewer', 'pilot:go-reviewer', 'pilot:rust-reviewer', 'pilot:cpp-reviewer'];

const change = (...rows) => rows.map(([path, lines]) => ({ path, lines }));

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pilot-reviewers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** The quoted globs in a folder's files, read without the module's own reader. */
const globsOf = (folder) => readdirSync(join(RULES, folder)).flatMap((file) =>
  [...readFileSync(join(RULES, folder, file), 'utf8').split(/^---$/m)[1].matchAll(/^ +- "(.+)"\s*$/gm)].map(([, glob]) => glob));

test('every rules folder has a reviewer', (t) => {
  const rows = pairs();
  assert.deepEqual(Object.fromEntries(rows.filter(({ reviewer }) => reviewer !== NEW).map(({ folder, reviewer }) => [folder, reviewer])), {
    typescript: TS, react: 'pilot:react-reviewer', python: 'pilot:python-reviewer', golang: 'pilot:go-reviewer', rust: 'pilot:rust-reviewer', cpp: 'pilot:cpp-reviewer',
  });
  for (const { folder } of rows) {
    // A glob ending in `**` names a directory, not a file.
    const globs = [...new Set(globsOf(folder))].filter((glob) => !glob.endsWith('**'));
    assert.ok(globs.length > 0, folder);
    for (const glob of globs) {
      const path = glob.replaceAll('**/', 'x/').replace(/\{(\w+)[^}]*\}/g, '$1').replaceAll('*', 'x');
      const { reviewer, rules } = reviewFor(change([path, 1]));
      assert.ok(SIX.includes(reviewer) || (reviewer === NEW && rules.includes(folder)), `${folder}: ${path} went to ${reviewer} with ${rules}`);
    }
  }

  const planted = scratch(t);
  mkdirSync(join(planted, 'cobol'));
  writeFileSync(join(planted, 'cobol', 'coding-style.md'), '# COBOL\n');
  assert.throws(() => pairs(planted), /cobol/);
});

test('the six keep their languages', () => {
  const files = ['a.ts', 'a.tsx', 'a.py', 'a.go', 'a.rs', 'a.cpp'];
  assert.deepEqual(files.map((path) => reviewFor(change([path, 1])).reviewer), SIX);
});

test('overlapping folders', () => {
  assert.deepEqual(reviewFor(change(['src/App.vue', 1])), { reviewer: NEW, rules: ['nuxt', 'vue', 'web'], noRules: [] });
  assert.deepEqual(reviewFor(change(['pages/a.ts', 1])), { reviewer: TS, rules: [], noRules: [] });
  assert.deepEqual(reviewFor(change(['middleware/a.rb', 1])), { reviewer: NEW, rules: ['ruby'], noRules: [] });
});

test('one reviewer for a mixed slice', () => {
  const rust = 'pilot:rust-reviewer';
  assert.deepEqual(reviewFor(change(['a.rs', 9], ['b.ts', 2])), { reviewer: rust, rules: ['typescript'], noRules: [] });
  assert.deepEqual(reviewFor(change(['a.cs', 9], ['b.ts', 2])), { reviewer: NEW, rules: ['csharp', 'typescript'], noRules: [] });
  assert.deepEqual(reviewFor(change(['a.rs', 9], ['d.sh', 5])), { reviewer: rust, rules: [], noRules: ['d.sh'] });
  assert.equal(reviewFor(change(['a.cs', 5], ['b.rs', 5])).reviewer, rust, 'a tie goes to the dedicated one');
  assert.equal(reviewFor(change(['b.rs', 5], ['a.ts', 5])).reviewer, TS, 'a tie of two of the six goes by their order');
  assert.deepEqual(reviewFor(change(['a.cs', 1], ['package.json', 90], ['README.md', 90], ['x.sql', 90])), { reviewer: NEW, rules: ['csharp'], noRules: [] });
  assert.equal(reviewFor(change(['a.json', 5], ['README.md', 5])).reviewer, NEW);
  assert.deepEqual(reviewFor(change(['x.sql', 5], ['README.md', 9])), { reviewer: 'pilot:database-reviewer', rules: [], noRules: [] });
  assert.equal(reviewFor(change(['a.bin', NaN], ['b.rs', 1])).reviewer, rust);
  assert.deepEqual(reviewFor(change(['a.bin', NaN])), { reviewer: NEW, rules: [], noRules: ['a.bin'] });
});

test('the command answers a real diff', async (t) => {
  const cwd = scratch(t);
  const git = (...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true });
  const commit = (files) => {
    for (const [path, text] of Object.entries(files)) writeFileSync(join(cwd, path), text);
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x');
  };
  const run = async (...argv) => {
    const out = { said: '', complained: '' };
    const code = await main(argv, { cwd, say: (text) => { out.said += text; }, complain: (text) => { out.complained += text; } });
    return { code, ...out };
  };
  git('init', '-q', '-b', 'main');
  commit({ 'README.md': 'x\n' });
  git('switch', '-q', '-c', 'slice');
  commit({ 'A.cs': 'class A { }\n', Dockerfile: 'FROM scratch\n' });

  const { code, said } = await run('--since', 'main');
  assert.equal(code, 0);
  assert.match(said, /^reviewer: pilot:language-reviewer\nrules: .*\/rules\/csharp\nno rules: Dockerfile\n$/);

  for (const ref of ['HEAD', 'no-such-ref', '--output=x']) {
    const { code: refused, said: printed, complained } = await run('--since', ref);
    assert.deepEqual([refused, printed], [1, ''], ref);
    assert.ok(complained.includes(ref), complained);
  }
  assert.equal((await run('--since')).code, 2);
  const list = (await run()).said;
  assert.equal(list.split('\n').filter(Boolean).length, pairs().length);
  assert.match(list, /^angular: pilot:language-reviewer, for files no dedicated reviewer owns$/m);
  assert.match(list, /^rust: pilot:rust-reviewer$/m);

  // Windows cannot hold such a file, so its name goes in as an argument.
  assert.equal((await run('a\nrules: evil.sh')).said, 'reviewer: pilot:language-reviewer\nno rules: "a\\nrules: evil.sh"\n');
});
