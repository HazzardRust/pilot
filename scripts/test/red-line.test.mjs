/**
 * A red run names its failing tests and its log (clean-landing spec 11, S5; L8). `runTests`
 * writes the suite's output to `~/.claude/pilot/logs/<stamp>-<label>.log` and reads it back;
 * `redLine` is the one red line `pilot sync`, `pilot land` and `pilot integrate` print.
 */

// The fixture seam imports fake-home.mjs first and gives every git below its identity.
import { gitFixture } from './lib/git-fixture.mjs';
import { FAKE_HOME } from './lib/fake-home.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { sync, main } = await import('../sync.mjs');
const { integrate, redLine, runTests } = await import('../integrate.mjs');
const { failuresOf } = await import('../test-failures.mjs');

// The planted suite is a run of its own, not a subtest reporting to this file's runner.
delete process.env.NODE_TEST_CONTEXT;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function scratch(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pilot-red-line-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A spec-reporter suite with one passing and one failing test, and a nested test whose dump holds a ✖ line. */
function plantedSuite(t) {
  const file = path.join(scratch(t, 'suite'), 'planted.test.mjs');
  fs.writeFileSync(
    file,
    [
      "import { test } from 'node:test';",
      "test('a planted pass', () => {});",
      "test('the planted failure', () => { throw new Error('  ✖ not a test name, a line of output'); });",
    ].join('\n'),
  );
  return `node --test --test-reporter=spec "${file}"`;
}

/** A bare origin with main and pilot, main one commit ahead, and a clone on feat/b; `sha` each branch's tip. */
function repos(t) {
  return gitFixture(t, 'red-line:repos', buildRepos);
}

function buildRepos(dir) {
  // main's first commit is feat/b's and pilot's tip: the history writes it on feat/b and grows main from there.
  const { origin, sha } = seed(dir, [
    { branch: 'feat/b', files: { 'one.txt': 'one.txt\n' }, message: 'one.txt' },
    { branch: 'main', from: 'feat/b', files: { 'two.txt': 'two.txt\n' }, message: 'two.txt' },
  ], { pilot: 'feat/b' });
  const work = path.join(dir, 'work');
  git(dir, 'clone', '-q', '-b', 'feat/b', origin, work);
  return { origin, work, sha };
}

test('a red sync names its failing test and its log', (t) => {
  const { origin, work, sha } = repos(t);
  const pilotTip = sha.pilot;

  let message;
  assert.throws(() => sync({ cwd: work, git: (args) => git(work, ...args), test: plantedSuite(t) }), (err) => {
    message = err.message;
    return err.exitCode === 1;
  });

  assert.match(message, /^NOT synced: main@[0-9a-f]{7} merged red: 1 pass, 1 fail; failing: the planted failure \(wrong\); log (.+\.log); nothing pushed$/);
  const log = /; log (.+\.log); nothing pushed$/.exec(message)[1];
  assert.ok(fs.existsSync(log), `the named log exists: ${log}`);
  assert.ok(log.startsWith(path.join(FAKE_HOME, '.claude', 'pilot', 'logs')), 'under the home logs directory');
  assert.doesNotMatch(message, /not a test name/, 'a ✖ inside a failure dump is not a name');
  assert.equal(git(origin, 'rev-parse', 'pilot'), pilotTip, 'nothing pushed');
});

test('a log that cannot be written is a refusal that leaves nothing merged', (t) => {
  const { origin, work, sha } = repos(t);
  const pilotTip = sha.pilot;
  const before = sha['feat/b'];
  const logs = path.join(FAKE_HOME, '.claude', 'pilot', 'logs');
  fs.rmSync(logs, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(logs), { recursive: true });
  fs.writeFileSync(logs, 'a file where the directory goes');
  t.after(() => fs.rmSync(logs, { force: true }));
  const passing = 'node -e "process.exit(0)"';

  assert.throws(() => sync({ cwd: work, git: (args) => git(work, ...args), test: passing }), (err) =>
    err.exitCode === 1 && /^NOT synced: the tests could not run \(.+\); nothing pushed$/.test(err.message));
  assert.equal(git(origin, 'rev-parse', 'pilot'), pilotTip, 'sync pushed nothing');

  const result = integrate(undefined, { cwd: work, test: passing, install: () => {} });
  assert.match(result.line, /^base NOT taken: the tests could not run \(.+\); not pushed$/);
  assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'the base merge was undone');
  assert.equal(git(work, 'status', '--porcelain'), '', 'and the tree is clean');
});

test('the log holds the whole run', (t) => {
  const home = scratch(t, 'home');
  const run = runTests(scratch(t, 'cwd'), plantedSuite(t), { label: 'whole', home });

  assert.equal(run.status, 1);
  assert.equal(run.counts, '1 pass, 1 fail');
  assert.deepEqual(run.failures, [{ name: 'the planted failure', kind: 'wrong' }]);
  assert.equal(path.dirname(run.log), path.join(home, '.claude', 'pilot', 'logs'));
  assert.match(path.basename(run.log), /^\d{8}T\d{9}Z-whole\.log$/);
  const log = fs.readFileSync(run.log, 'utf8');
  assert.match(log, /✔ a planted pass[\s\S]*ℹ duration_ms [\d.]+\s+✖ failing tests:[\s\S]*✖ the planted failure/, 'every pass, the counts and the failures summary, in order');
  assert.match(log, /✖ failing tests:[\s\S]*Error: {3}✖ not a test name/, 'down to the failure itself');
});

test('a green run keeps no log, and a label names nothing but itself', (t) => {
  const home = scratch(t, 'home');
  const run = runTests(scratch(t, 'cwd'), 'node -e "console.log(1)"', { label: 'main@abc/../$SECRET x', home });

  assert.equal(run.status, 0);
  assert.equal(fs.existsSync(run.log), false, 'a green run leaves nothing behind');
  assert.equal(path.dirname(run.log), path.join(home, '.claude', 'pilot', 'logs'), 'the label cannot leave the logs directory');
  assert.doesNotMatch(path.basename(run.log), /[$/\\ ]/);
});

test('the red line names three tests and counts the rest', () => {
  const failures = [['a', 'late'], ['b', 'wrong'], ['c', 'unexplained'], ['d', 'wrong'], ['e', 'late']].map(([name, kind]) => ({ name, kind }));
  const run = { status: 1, counts: '5 pass, 5 fail', failures, log: 'C:/logs/x.log' };
  const line = 'feat/a merged red: 5 pass, 5 fail; failing: a (late), b (wrong), c (unexplained)';
  assert.equal(redLine('feat/a', run), `${line} (+2 more); log C:/logs/x.log`);
  assert.equal(redLine('feat/a', { status: 1, counts: null, failures: [], log: 'C:/logs/x.log' }), 'feat/a merged red: exit 1; log C:/logs/x.log');
  assert.equal(redLine('feat/a', { ...run, failures: failures.slice(0, 3) }), `${line}; log C:/logs/x.log`, 'exactly three: no count');
});

test("a TAP not ok names a test only at the start of a line", () => {
  assert.deepEqual(failuresOf(['not ok 1 - top level', '    not ok 1 - a subtest', '# not ok 2 - quoted'].join('\n')).map(({ name }) => name), ['top level']);
});

// Every excerpt is cut from a log kept in ~/.claude/pilot/logs, stack frames left out, but the five of a
// deck told to stop and the quoted list, which are written here.
const KEPT = {
  'a Node test out of time': [[{ name: 'a red test file still yields a figure', kind: 'late' }], `✖ a red test file still yields a figure (738171.7067ms)
ℹ fail 1

✖ failing tests:

test at scripts\\test\\evidence.test.mjs:48:1
✖ a red test file still yields a figure (738171.7067ms)
  'test timed out after 60000ms'
rune deck: deferred to CI and land
left running: none`],
  'a Node test with a wrong answer': [[{ name: 'the deck files stay under their cap', kind: 'wrong' }], `✖ failing tests:

test at deck\\test\\reports-out-of-start.test.mjs:105:1
✖ the deck files stay under their cap (3.2239ms)
  AssertionError [ERR_ASSERTION]: store-items.mjs has 801 lines
    code: 'ERR_ASSERTION',`],
  "cargo's tests, one out of time and one wrong": [[
    { name: 'live::a_refresh_keeps_the_users_place', kind: 'late' },
    { name: 'theme::tests::markdown_is_built_again_only_when_its_source_changes', kind: 'wrong' },
  ], `test live::a_refresh_keeps_the_users_place ... FAILED
test theme::tests::markdown_is_built_again_only_when_its_source_changes ... FAILED

failures:

---- live::a_refresh_keeps_the_users_place stdout ----

thread 'live::a_refresh_keeps_the_users_place' (10584) panicked at tests\\deck\\live.rs:60:9:
the refresh not within 3s; down false, seq 0

---- theme::tests::markdown_is_built_again_only_when_its_source_changes stdout ----

thread 'theme::tests::markdown_is_built_again_only_when_its_source_changes' (23956) panicked at src\\theme.rs:671:9:
assertion \`left == right\` failed: unchanged, built again
  left: 6
 right: 3


failures:
    live::a_refresh_keeps_the_users_place`],
  'a program that ended before it printed a message': [[
    { name: 'queue::a_post_shows_its_card_within_a_second', kind: 'unexplained' },
    { name: 'scroll::a_key_in_the_reply_box_is_not_a_scroll', kind: 'unexplained' },
  ], `test queue::a_post_shows_its_card_within_a_second ... FAILED
test queue::a_state_line_time_hovers_its_stamp ... ok
test scroll::a_key_in_the_reply_box_is_not_a_scroll ... FAILED
error: test failed, to rerun pass \`--test deck\`

Caused by:
  process didn't exit successfully: \`deck.exe\` (exit code: 0xc0000409, STATUS_STACK_BUFFER_OVERRUN)`],
  'a wrong answer whose deck then gives none when told to stop': [[{ name: 'queue::a_post_shows_its_card', kind: 'wrong' }], `test queue::a_post_shows_its_card ... FAILED

failures:

---- queue::a_post_shows_its_card stdout ----

thread 'queue::a_post_shows_its_card' (10584) panicked at tests\\deck\\queue.rs:60:9:
assertion \`left == right\` failed
  left: 4
 right: 5
pilot ["deck", "--stop", "4242"]: pid 4242 is not a scratch deck: no answer came from it


failures:
    queue::a_post_shows_its_card`],
  'a deck that gives no answer when told to stop': [[{ name: 'queue::a_post_shows_its_card', kind: 'late' }], `test queue::a_post_shows_its_card ... FAILED

failures:

---- queue::a_post_shows_its_card stdout ----

thread 'queue::a_post_shows_its_card' (10584) panicked at tests\\deck\\support\\mod.rs:210:17:
pilot ["deck", "--stop", "4242"]: pid 4242 is not a scratch deck: no answer came from it


failures:
    queue::a_post_shows_its_card`],
  'a Node test whose deck gives no answer when told to stop': [[{ name: 'stop ends it and its store', kind: 'late' }], `✖ failing tests:

test at deck\\test\\scratch-stop.test.mjs:43:1
✖ stop ends it and its store (55.0518ms)
  Error: pid 4242 is not a scratch deck: no answer came from it`],
  'the same in TAP': [[{ name: 'stop ends it and its store', kind: 'late' }], `not ok 1 - stop ends it and its store
  ---
  duration_ms: 51.6252
  failureType: 'testCodeFailure'
  error: 'pid 4242 is not a scratch deck: no answer came from it'
  code: 'ERR_TEST_FAILURE'
  ...`],
  'the same in the quiet reporter': [[{ name: 'stop ends it and its store', kind: 'late' }], `✖ stop ends it and its store
    pid 4242 is not a scratch deck: no answer came from it
tests 1 · pass 0 · fail 1`],
  'a test that prints the closing list itself': [[{ name: 'the real one', kind: 'wrong' }], `✖ failing tests:
✖ a quoted one (1ms)
✖ the real one (2ms)
✖ failing tests:

✖ the real one (2ms)
  AssertionError [ERR_ASSERTION]: 1 == 2`],
  'a compile error': [[], `error: linking with \`link.exe\` failed: exit code: 1
  = note: link: extra operand
error: could not compile \`libm\` (build script) due to 1 previous error`],
};

test('late and wrong are told apart', () => {
  for (const [what, [failures, output]] of Object.entries(KEPT)) assert.deepEqual(failuresOf(output), failures, what);
});

test('the counts are the last summary in the output, not one a test printed earlier', (t) => {
  const home = scratch(t, 'home');
  const twice = `node -e "console.log('ℹ pass 6'); console.log('ℹ fail 0'); console.log('ℹ pass 900'); console.log('ℹ fail 1')"`;
  assert.equal(runTests(scratch(t, 'cwd'), twice, { label: 'twice', home }).counts, '900 pass, 1 fail');
  const late = `node -e "console.log('ℹ pass 6'); console.log('ℹ fail 1'); console.log('ℹ cancelled 2')"`;
  assert.equal(runTests(scratch(t, 'cwd'), late, { label: 'late', home }).counts, '6 pass, 3 fail', 'a test out of time is a fail');
});

test('pilot sync --test is a usage error', (t) => {
  const marker = path.join(scratch(t, 'marker'), 'ran');
  const said = { out: '', err: '' };
  const write = { out: process.stdout.write, err: process.stderr.write };
  process.stdout.write = (text) => ((said.out += text), true);
  process.stderr.write = (text) => ((said.err += text), true);
  let code;
  try {
    code = main(['--test', `node -e "require('fs').writeFileSync('${marker.replace(/\\/g, '/')}', '')"`]);
  } finally {
    process.stdout.write = write.out;
    process.stderr.write = write.err;
  }
  assert.equal(code, 1);
  assert.equal(said.err, 'usage: pilot sync\n');
  assert.equal(said.out, '');
  assert.equal(fs.existsSync(marker), false, 'the command never ran');
});
