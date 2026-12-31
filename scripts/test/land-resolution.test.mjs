/**
 * A resolved conflict is checked by the host before it lands (honest-checks spec 5; L4-L6, A4): the landing carries the
 * kept resolution onto the feature branch and stops, and a later landing lands it on green. Every case runs real git on a
 * scratch bare "origin" under os.tmpdir(), the host's answers scripted by sha; nothing here reaches a real remote.
 */
// The suite pins PILOT_BRANCH (scripts/gate.mjs); a bare `node --test` of this file pins the same name.
process.env.PILOT_BRANCH ||= 'pilot';

import { gitFixture } from './lib/git-fixture.mjs';
import { commitFile, git, GREEN_RUN, mainSays, passing } from './lib/land-repos.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { githubHost } from '../../deck/host-github.mjs';
import { carryResolution } from '../land.mjs';
import { seed } from './lib/seed.mjs';

const WORKFLOW = { '.github/workflows/gate.yml': 'on: push\n' };
const PENDING = { ...GREEN_RUN, status: 'in_progress', conclusion: null };
const RED = { ...GREEN_RUN, conclusion: 'failure' };
const REF = 'refs/pilot/resolved/b';

/** Origin's pilot and feat/b edit shared.txt two ways, a workflow in the tree when `ci`; `b` is a clone on feat/b, `other` one that moves pilot. */
const conflicting = (t, { ci = true } = {}) => gitFixture(t, `land-resolution:${ci}`, (dir) => {
  const { origin, sha } = seed(dir, [
    { branch: 'main', files: { 'shared.txt': 'one\n', ...(ci && WORKFLOW) }, message: 'main' },
    { branch: 'feat/b', from: 'main', files: { 'shared.txt': 'b\n', 'b.txt': 'b\n' }, message: 'b edits shared' },
    { branch: 'pilot', from: 'main', files: { 'shared.txt': 'pilot\n' }, message: 'pilot edits shared' },
  ]);
  const [b, other] = [path.join(dir, 'b'), path.join(dir, 'other')];
  git(dir, 'clone', '-q', '-b', 'feat/b', origin, b);
  git(dir, 'clone', '-q', '-b', 'pilot', origin, other);
  return { origin, b, other, signed: sha['feat/b'], pilot: sha.pilot, keep: `${b}-land-b` };
});

/** The runs each sha answers with; a sha not in it has none, and a null one cannot be read. */
const hostOf = (runs) => githubHost((args) => {
  const sha = args[0] === 'api' ? /\/commits\/([0-9a-f]{40})\/check-runs/.exec(args[1])?.[1] : undefined;
  if (sha === undefined) return '[]';
  if (runs[sha] === null) throw new Error('HTTP 502');
  const list = runs[sha] ?? [];
  return JSON.stringify({ total_count: list.length, check_runs: list });
});

/** Lands from `b` on a host answering `runs`; `through` stands in for its git. */
const lands = ({ b }, runs, { argv = [], through = (args) => git(b, ...args) } = {}) => mainSays(argv, { cwd: b, git: through, host: hostOf(runs), test: passing, wait: 0 });

/** The conflict in the kept worktree resolved by hand and committed, as the lander does it. */
function resolve(keep, text = 'both\n') {
  fs.writeFileSync(path.join(keep, 'shared.txt'), text);
  git(keep, 'add', 'shared.txt');
  git(keep, 'commit', '-q', '--no-edit');
}

/** `conflicting`, its first landing stopped on the conflict and the conflict resolved. */
function resolved(t, options) {
  const repos = conflicting(t, options);
  assert.equal(lands(repos, { [repos.signed]: [GREEN_RUN] }, options).code, 3);
  resolve(repos.keep);
  return repos;
}

/** `carryResolution` from `b`, as the landing calls it. */
const carry = ({ b, signed }, given = {}) => {
  const run = Object.assign((args) => git(b, ...args), { forget() {} });
  return carryResolution({ cwd: b, git: run, host: hostOf({}), head: 'feat/b', name: 'pilot', runs: 'origin', tip: signed, ...given });
};
const tips = ({ origin }) => ({ feat: git(origin, 'rev-parse', 'feat/b'), pilot: git(origin, 'rev-parse', 'pilot') });
const parentsOf = (repo, sha) => git(repo, 'log', '-1', '--format=%P', sha).split(' ');

test('the carry is the resolution and nothing else', (t) => {
  const repos = resolved(t);
  const tree = git(repos.keep, 'rev-parse', 'HEAD^{tree}');
  const { sha } = carry(repos);
  assert.deepEqual(tips(repos), { feat: sha, pilot: repos.pilot }, 'on the feature branch, pilot unmoved');
  assert.deepEqual([git(repos.origin, 'rev-parse', `${sha}^{tree}`), parentsOf(repos.origin, sha)], [tree, [repos.signed, repos.pilot]]);
  assert.equal(git(repos.b, 'rev-parse', REF), sha);
  assert.equal(fs.existsSync(repos.keep), false);
  assert.equal(carry(repos), null, 'nothing kept, nothing carried');
});

test('nothing is carried where no host would check it', (t) => {
  const repos = resolved(t);
  for (const given of [{ host: null }, { runs: 'fork' }, { runs: null }]) assert.equal(carry(repos, given), null, JSON.stringify(given));
  assert.equal(tips(repos).feat, repos.signed);
  const bare = resolved(t, { ci: false });
  assert.equal(carry(bare), null, 'no CI configured');
  const landed = lands(bare, {});
  assert.equal(landed.code, 0, `it lands on the local tests, as before: ${landed.out}`);
});

test('a kept merge nobody had to resolve lands at once', (t) => {
  const repos = conflicting(t);
  commitFile(repos.b, 'shared.txt', 'one\n', 'the feature leaves shared.txt alone');
  const tip = git(repos.b, 'rev-parse', 'HEAD');
  git(repos.b, 'worktree', 'add', '-q', '--detach', repos.keep, 'origin/pilot');
  git(repos.keep, 'merge', '-q', '--no-ff', '-m', 'Merge feat/b into pilot', tip);
  assert.equal(carry(repos, { tip }), null);
  const landed = lands(repos, { [tip]: [GREEN_RUN] });
  assert.equal(landed.code, 0, landed.out);
});

test('a resolved merge lands on its own green, and on nothing less', (t) => {
  const repos = resolved(t);
  const signedGreen = { [repos.signed]: [GREEN_RUN] };
  const stopped = lands(repos, signedGreen);
  const { feat } = tips(repos);
  const at = feat.slice(0, 7);
  assert.deepEqual(stopped, { code: 1, out: `NOT landed: feat/b now holds the resolved merge at ${at}; it lands once its checks are green\n` });
  for (const [answer, line] of [
    [[], `checks none at ${at}`],
    [[PENDING], `checks pending at ${at}: ${GREEN_RUN.name}`],
    [[RED], `checks red at ${at}: ${GREEN_RUN.name}`],
    [[{ ...GREEN_RUN, conclusion: 'cancelled' }], `checks none at ${at}: cancelled: ${GREEN_RUN.name}`],
    [[{ ...GREEN_RUN, conclusion: 'skipped' }], `checks none at ${at}: skipped: ${GREEN_RUN.name}`],
    [null, `checks unread at ${at}: HTTP 502`],
  ]) {
    const refused = lands(repos, { ...signedGreen, [feat]: answer });
    assert.equal(refused.code, 1);
    assert.ok(refused.out.endsWith(`NOT landed: ${line}; nothing pushed\n`), refused.out);
    assert.deepEqual(tips(repos), { feat, pilot: repos.pilot }, line);
  }
  const landed = lands(repos, { ...signedGreen, [feat]: [GREEN_RUN] });
  assert.equal(landed.code, 0, landed.out);
  assert.deepEqual(parentsOf(repos.origin, 'pilot'), [repos.pilot, feat]);
  assert.equal(git(repos.origin, 'show', 'pilot:shared.txt'), 'both');
  assert.equal(git(repos.b, 'for-each-ref', REF), '', 'the mark goes with the landing');
});

test('a stopped carry is picked up', (t) => {
  const refusedPush = resolved(t);
  const { b, origin, keep, signed } = refusedPush;
  const isCarry = (args) => args[0] === 'push' && args.at(-1).endsWith(':refs/heads/feat/b');
  const fails = (message) => { throw Object.assign(new Error(message), { stderr: message }); };
  const refused = lands(refusedPush, {}, { through: (args) => (isCarry(args) ? fails('error: failed to push some refs') : git(b, ...args)) });
  assert.deepEqual(refused, { code: 1, out: `NOT landed: the push of feat/b failed (error: failed to push some refs); the resolution is kept in ${keep}\n` });
  assert.deepEqual([tips(refusedPush).feat, fs.existsSync(keep)], [signed, true]);

  // The next one's push arrives, its answer does not: the kept worktree is still there.
  const noAnswer = lands(refusedPush, {}, { through: (args) => {
    const said = git(b, ...args);
    return isCarry(args) ? fails('fatal: the remote end hung up unexpectedly') : said;
  } });
  assert.equal(noAnswer.code, 1);
  const { feat } = tips(refusedPush);
  assert.deepEqual([parentsOf(origin, feat)[0], fs.existsSync(keep)], [signed, true]);
  const waiting = lands(refusedPush, { [feat]: [PENDING] });
  assert.match(waiting.out, new RegExp(`NOT landed: checks pending at ${feat.slice(0, 7)}`));
  assert.equal(lands(refusedPush, { [feat]: [GREEN_RUN] }).code, 0);
  assert.equal(git(origin, 'rev-parse', 'pilot^2'), feat, 'it went on from the merge it had pushed');
});

test('a kept merge git cannot read stops the landing', (t) => {
  const repos = resolved(t);
  fs.writeFileSync(path.join(repos.b, '.git', 'worktrees', path.basename(repos.keep), 'HEAD'), `${'d'.repeat(40)}\n`);
  assert.throws(() => carry(repos), { exitCode: 1, message: /^NOT landed: the merge kept in .* could not be read \(.*\); nothing pushed$/ });
  assert.equal(lands(repos, { [repos.signed]: [GREEN_RUN] }).code, 1);
  assert.deepEqual(tips(repos), { feat: repos.signed, pilot: repos.pilot });
});

test('pilot moving into a second conflict is resolved and carried again', (t) => {
  const repos = resolved(t);
  const first = carry(repos).sha;
  commitFile(repos.other, 'shared.txt', 'pilot again\n', 'pilot moves');
  git(repos.other, 'push', '-q', 'origin', 'pilot');
  const conflicts = lands(repos, { [first]: [GREEN_RUN] });
  assert.equal(conflicts.code, 3, conflicts.out);
  resolve(repos.keep, 'all three\n');
  assert.match(lands(repos, { [first]: [GREEN_RUN] }).out, /now holds the resolved merge/);
  const { feat, pilot } = tips(repos);
  assert.deepEqual(parentsOf(repos.origin, feat), [first, pilot]);
});

test('a resolution made over an earlier one is carried though pilot no longer conflicts', (t) => {
  const repos = resolved(t);
  commitFile(repos.other, 'shared.txt', 'one\n', 'pilot takes its edit back');
  git(repos.other, 'push', '-q', 'origin', 'pilot');
  const green = { [repos.signed]: [GREEN_RUN] };
  assert.equal(lands(repos, green).code, 3, 'the resolution itself conflicts with pilot');
  resolve(repos.keep, 'by hand\n');
  assert.match(lands(repos, green).out, /now holds the resolved merge/);
  assert.equal(git(repos.origin, 'show', 'feat/b:shared.txt'), 'by hand');
});

test('a small job lands its own merge only', (t) => {
  const { signed } = conflicting(t);
  const argv = ['--signed', signed];
  const small = resolved(t, { argv });
  assert.match(lands(small, {}, { argv }).out, /now holds the resolved merge/);
  const { feat } = tips(small);
  assert.match(lands(small, { [feat]: [PENDING] }, { argv }).out, /checks pending/, 'past the guard, the worktree caught up');
  commitFile(small.b, 'later.txt', 'unseen\n', 'after the Sign off');
  const later = git(small.b, 'rev-parse', 'HEAD');
  assert.match(lands(small, { [later]: [GREEN_RUN] }, { argv }).out, new RegExp(`feat/b has moved past ${signed.slice(0, 7)}, the commit that was signed`));
  git(small.b, 'reset', '-q', '--hard', feat);
  assert.equal(lands(small, { [feat]: [GREEN_RUN] }, { argv }).code, 0);
  assert.equal(git(small.origin, 'rev-parse', 'pilot^2'), feat);
});

test('a small job whose second carry was refused still stands on its first', (t) => {
  const { signed } = conflicting(t);
  const argv = ['--signed', signed];
  const small = resolved(t, { argv });
  assert.equal(lands(small, {}, { argv }).code, 1);
  const first = tips(small).feat;
  const green = { [first]: [GREEN_RUN] };
  commitFile(small.other, 'shared.txt', 'pilot again\n', 'pilot moves');
  git(small.other, 'push', '-q', 'origin', 'pilot');
  assert.equal(lands(small, green, { argv }).code, 3);
  resolve(small.keep, 'all three\n');
  const refused = lands(small, green, { argv, through: (args) => {
    if (args[0] === 'push' && args.at(-1).endsWith(':refs/heads/feat/b')) throw new Error('refused');
    return git(small.b, ...args);
  } });
  assert.match(refused.out, /the push of feat\/b failed/);
  assert.match(lands(small, green, { argv }).out, /now holds the resolved merge/);
  assert.equal(parentsOf(small.origin, tips(small).feat)[0], first);
});

test('a small job carries no commit nobody signed', (t) => {
  const repos = conflicting(t);
  const argv = ['--signed', repos.signed];
  commitFile(repos.b, 'later.txt', 'unseen\n', 'after the Sign off');
  const later = git(repos.b, 'rev-parse', 'HEAD');
  assert.equal(lands(repos, { [later]: [GREEN_RUN] }).code, 3);
  resolve(repos.keep);
  const { feat } = tips(repos);
  assert.match(lands(repos, { [later]: [GREEN_RUN] }, { argv }).out, /has moved past/);
  assert.deepEqual([tips(repos).feat, git(repos.b, 'for-each-ref', REF)], [feat, '']);
});
