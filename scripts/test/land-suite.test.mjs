/**
 * The landing runs the full suite unless green CI proved a tree (suite-at-landing spec 3, 7, L8;
 * cheap-suite spec 5, L7, A2): with no proof the feature merge passes `mergeIntoPilot` no `since`,
 * so a repository with a `pilot:test-since` script still runs `npm test` once, and the comment on the
 * feature PR carries that run's counts; with a proof it passes the proved tree, and the selection
 * runs since it. `gh` is faked; the landing runs against a scratch bare "origin".
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { repos, land, fakeGh, git, commitFile, mainSays } from './lib/land-repos.mjs';
import { scratch } from './lib/scratch.mjs';
import { seed as seedHistory } from './lib/seed.mjs';
import { MERGE_DEFERRED, scopeLine } from '../select-tests.mjs';
import { recordRun } from '../test-ledger.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { comment } = await import('../land.mjs');

const bodyOf = (calls) => calls.find((args) => args[1] === 'comment')?.[4];

test('no counts, the old comment', () => {
  const { host, calls } = fakeGh([{ number: 7, headRefName: 'feat/a' }]);

  comment({ host, head: 'feat/a', sha: 'abc1234', counts: null });

  assert.equal(bodyOf(calls), 'landed on pilot at abc1234');
});

test('the feature merge is the full run', (t) => {
  const { gitIn, a: work } = repos(t, 'a');
  const trace = path.join(path.dirname(work), 'suite-trace.txt');
  // A package with no dependencies: `npm ci` has nothing to fetch. Each script logs how it was called.
  commitFile(work, 'run.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(trace)}, process.argv.slice(2).join(' ') + '\\n');\nconsole.log('ℹ pass 12');\nconsole.log('ℹ fail 0');\n`, 'run');
  const pkg = { name: 'fixture', version: '1.0.0', scripts: { test: 'node run.mjs full', 'pilot:test-since': 'node run.mjs changed' } };
  commitFile(work, 'package.json', `${JSON.stringify(pkg, null, 2)}\n`, 'package');
  commitFile(work, 'package-lock.json', `${JSON.stringify({ name: 'fixture', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'fixture', version: '1.0.0' } } }, null, 2)}\n`, 'lock');
  git(work, 'push', '-q', 'origin', 'feat/a');
  const { host, calls } = fakeGh([{ number: 7, headRefName: 'feat/a' }]);

  const result = land({ cwd: work, git: gitIn(work), host });

  assert.equal(result.commentFailed, undefined);
  const runs = fs.readFileSync(trace, 'utf8').trim().split('\n');
  assert.equal(runs.filter((line) => line.startsWith('full')).length, 1, 'npm test ran once');
  assert.ok(runs.every((line) => !line.startsWith('changed')), 'no pilot:test-since run');
  assert.ok(runs.every((line) => !line.includes('--since')), 'no --since');
  assert.equal(bodyOf(calls), `landed on pilot at ${result.sha}; full suite 12 pass, 0 fail`);
});

/**
 * A pilot already holding a package whose `test` and `pilot:test-since` scripts log how they were
 * called, and `feat/a` cut from it changing only `a.txt`, so no trigger file stands in the feature's diff.
 */
function suiteOnPilot(t) {
  // Built once per file and restored per test (test-body-git S11): four tests start from it.
  return gitFixture(t, 'land-suite:on-pilot', (dir) => {
    const trace = path.join(dir, 'suite-trace.txt');
    const pkg = { name: 'fixture', version: '1.0.0', scripts: { test: 'node run.mjs full', 'pilot:test-since': 'node run.mjs changed' } };
    // The commits the porcelain build made on main and pushed to pilot, and feat/a cut from it, in one fast-import.
    const { origin, sha } = seedHistory(dir, [
      { branch: 'main', files: { 'shared.txt': 'one\n' }, message: 'main' },
      { branch: 'main', files: { 'run.mjs': `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(trace)}, process.argv.slice(2).join(' ') + '\\n');\nconsole.log('ℹ pass 12');\nconsole.log('ℹ fail 0');\n` }, message: 'run' },
      { branch: 'main', files: { 'package.json': `${JSON.stringify(pkg, null, 2)}\n` }, message: 'package' },
      { branch: 'main', files: { 'package-lock.json': `${JSON.stringify({ name: 'fixture', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'fixture', version: '1.0.0' } } }, null, 2)}\n` }, message: 'lock' },
      { branch: 'feat/a', files: { 'a.txt': 'a\n' }, message: 'feat a' },
    ], { pilot: 'main' });
    const work = path.join(dir, 'a');
    git(dir, 'clone', '-q', '-b', 'feat/a', origin, work);
    fs.writeFileSync(path.join(work, '.git', 'refs', 'heads', 'main'), `${sha.main}\n`);
    return { work, trace, tree: git(work, 'rev-parse', 'HEAD^{tree}') };
  });
}

const OSES = ['ubuntu-latest', 'windows-latest', 'macos-latest'];

/** `host` with its `testedTrees` answering one row per OS on `tree`, each concluding `conclusion(os)`. */
const proving = (host, tree, conclusion = () => 'success') => ({ ...host, testedTrees: () => OSES.map((os) => ({ name: `gate (${os})`, conclusion: conclusion(os), tree })) });

/** Moves origin's pilot to other code, as another feature's landing does, and back to `feat/a`. */
function movePilot(work) {
  git(work, 'checkout', '-q', '-b', 'moved', 'origin/pilot');
  commitFile(work, 'other.txt', 'other\n', 'another landing');
  git(work, 'push', '-q', 'origin', 'moved:pilot');
  git(work, 'checkout', '-q', 'feat/a');
  git(work, 'branch', '-q', '-D', 'moved');
}

test('a proved landing on a pilot that moved runs the selection since the proved tree', (t) => {
  const { work, trace, tree } = suiteOnPilot(t);
  movePilot(work);
  const { host, calls } = fakeGh([{ number: 7, headRefName: 'feat/a' }]);
  // A turn folder of its own, whose dead holder only a run that takes the turn removes.
  const tmp = scratch(t);
  const turns = path.join(tmp, 'pilot-gate-slots');
  fs.mkdirSync(turns);
  fs.writeFileSync(path.join(turns, 'slot-0.json'), JSON.stringify({ pid: 999_999_991, dir: 'C:/gone', since: '2026-10-12T00:00:00.000Z' }));
  const { PILOT_GATE_SLOT, TEMP, TMP, TMPDIR } = process.env;
  Object.assign(process.env, { PILOT_GATE_SLOT: '', TEMP: tmp, TMP: tmp, TMPDIR: tmp });
  t.after(() => {
    for (const [name, value] of Object.entries({ PILOT_GATE_SLOT, TEMP, TMP, TMPDIR })) value === undefined ? delete process.env[name] : (process.env[name] = value);
  });

  const said = mainSays([], { cwd: work, git: (args) => git(work, ...args), host: proving(host, tree) });

  assert.equal(said.code, 0, said.out);
  assert.deepEqual(fs.readdirSync(turns), [], "a landing's selection takes the turn, whatever its size, and frees it");
  assert.deepEqual(fs.readFileSync(trace, 'utf8').trim().split('\n'), [`changed --since=${tree}`]);
  assert.match(said.out, new RegExp(`^tests run: no green run of this code; ci proved ${tree.slice(0, 7)} on 3 jobs$`, 'm'));
  assert.match(bodyOf(calls), new RegExp(`; ci proved ${tree.slice(0, 7)} on 3 jobs, then 12 pass, 0 fail$`), 'the PR is not told the full suite ran');
});

test('a feature that changes .github/ since pilot is never proved, even on a green tree', (t) => {
  const { work, trace } = suiteOnPilot(t);
  fs.mkdirSync(path.join(work, '.github'));
  commitFile(work, '.github/ci.yml', 'on: push\n', 'ci');
  git(work, 'push', '-q', 'origin', 'feat/a');
  const { host } = fakeGh([{ number: 7, headRefName: 'feat/a' }]);

  const said = mainSays([], { cwd: work, git: (args) => git(work, ...args), host: proving(host, git(work, 'rev-parse', 'HEAD^{tree}')) });

  assert.equal(said.code, 0, said.out);
  assert.deepEqual(fs.readFileSync(trace, 'utf8').trim().split('\n'), ['full']);
  assert.match(said.out, /^tests run: no green run of this code; no ci proof: \.github\/ci\.yml changed$/m);
});

test('a proof that cannot be read is no proof: the landing runs the full suite and says why', (t) => {
  const { work, trace, tree } = suiteOnPilot(t);
  const { host } = fakeGh([{ number: 7, headRefName: 'feat/a' }]);
  // The first read of pilot's tip, the proof's base, answers no full sha: provenTree throws before it asks the host.
  // Abbreviated, not garbage: the main step reads the same snapshot and git still resolves it (land-pulls-main S1).
  let first = true;
  let short;
  const garbled = (args) => {
    const said = git(work, ...args);
    // The tip read is the for-each-ref snapshot's pilot line (land-batching S2); garble that line, first snapshot only.
    if (!first || args[0] !== 'for-each-ref' || !/ refs\/remotes\/origin\/pilot$/m.test(said)) return said;
    return ((first = false), said.replace(/^(\S{7})\S+(?= refs\/remotes\/origin\/pilot$)/m, (_, head) => (short = head)));
  };

  const said = mainSays([], { cwd: work, git: garbled, host: proving(host, tree) });

  assert.equal(first, false, "the proof read pilot's tip");
  assert.equal(said.code, 0, said.out);
  assert.deepEqual(fs.readFileSync(trace, 'utf8').trim().split('\n'), ['full']);
  assert.match(said.out, new RegExp(`^tests run: no green run of this code; no ci proof: checks: "${short}" is not a full commit sha$`, 'm'));
});

test('an unproved landing runs the full suite', (t) => {
  const { work, trace, tree } = suiteOnPilot(t);
  const { host } = fakeGh([{ number: 7, headRefName: 'feat/a' }]);
  const failing = proving(host, tree, (os) => (os === 'windows-latest' ? 'failure' : 'success'));

  const said = mainSays([], { cwd: work, git: (args) => git(work, ...args), host: failing });

  assert.equal(said.code, 0, said.out);
  assert.deepEqual(fs.readFileSync(trace, 'utf8').trim().split('\n'), ['full']);
  assert.match(said.out, /^tests run: no green run of this code; no ci proof: gate \(windows-latest\) concluded failure$/m);
});

// landing-fixes S11 B2: the merge that lands is the code GitHub proved in full, so nothing runs here.
test('a landing of the code GitHub proved starts no run', (t) => {
  const { work, trace, tree } = suiteOnPilot(t);
  const { host, calls } = fakeGh([{ number: 7, headRefName: 'feat/a' }]);

  const said = mainSays([], { cwd: work, git: (args) => git(work, ...args), host: proving(host, tree) });

  assert.equal(said.code, 0, said.out);
  assert.equal(fs.existsSync(trace), false, 'no test process');
  assert.match(said.out, new RegExp(`^tests reused: ci proved ${tree.slice(0, 7)} on 3 jobs \\(same code\\)$`, 'm'));
  assert.match(bodyOf(calls), /^landed on pilot at [0-9a-f]+$/);
  assert.equal(git(work, 'ls-remote', 'origin', 'refs/heads/pilot').slice(0, 7), /landed feat\/a on pilot at ([0-9a-f]{7})/.exec(said.out)[1], 'and pilot moved');
});

// B1 to B3 at the landing: a run in this computer's ledger, made before the run record's last commit.
test('a landing of code proved here starts no run; anything less than that proof does', async (t) => {
  const since = 'c'.repeat(40);
  const FULL = { full: 'npm test', scope: scopeLine({ files: null, reason: 'scripts/gate.mjs changed' }) };
  const some = { files: ['a', 'b'], total: 9, since };
  const red = { where: 'implementer', exit: 1 };
  for (const [name, rows, { moved = false, code = false } = {}, trace] of [
    ['a full run', [FULL], {}, null],
    ['a full run, and pilot moved', [FULL], { moved: true }, ['full']],
    ['a full run, and the code moved', [FULL], { code: true }, ['full']],
    ["a slice's or QA's selection", [{ scope: scopeLine(some) }], {}, ['full']],
    ["a merge's selection", [{ where: 'integrate', scope: scopeLine({ ...some, deferred: [MERGE_DEFERRED] }) }], {}, ['full']],
    ['a red run', [{ ...FULL, exit: 1 }], {}, ['full']],
    ['a full run, then a red one', [FULL, red], {}, ['full']],
  ]) {
    await t.test(name, (t) => {
      const { work, trace: file } = suiteOnPilot(t);
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'land-suite-home-'));
      t.after(() => fs.rmSync(home, { recursive: true, force: true }));
      const [sha, tree] = git(work, 'rev-parse', 'HEAD', 'HEAD^{tree}').split('\n');
      for (const over of rows) recordRun({ where: 'qa', branch: 'feat/a', sha, tree, since, command: `npm run pilot:test-since -- --since=${since}`, cargo: null, exit: 0, minutes: 1, ...over }, { home });
      if (code) commitFile(work, 'a.txt', 'again\n', 'the code moved');
      fs.mkdirSync(path.join(work, 'docs', 'design', 'a'), { recursive: true });
      commitFile(work, 'docs/design/a/run.json', '{"base":"pilot"}\n', 'chore(a): run record');
      git(work, 'push', '-q', 'origin', 'feat/a');
      if (moved) movePilot(work);
      const { host } = fakeGh([{ number: 7, headRefName: 'feat/a' }]);

      const said = mainSays([], { cwd: work, git: (args) => git(work, ...args), host, home });

      assert.equal(said.code, 0, said.out);
      assert.deepEqual(fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : null, trace, said.out);
      const line = trace === null ? `tests reused: qa ${sha.slice(0, 7)} (only the run record changed)`
        : rows.at(-1).exit === 1 ? `tests run: the last run of this code was red (${rows.at(-1).where ?? 'qa'} ${sha.slice(0, 7)})`
          : 'tests run: no green run of this code; no ci proof: ';
      assert.ok(said.out.split('\n').some((one) => one.startsWith(line)), said.out);
    });
  }
});
