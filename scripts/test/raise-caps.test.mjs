/**
 * S2 of landing-fixes: a landing raises its own process cap (spec 3-6; A1-A3, A7, A9). A run red on the gate's
 * caps alone lands with the cap raised, by at most 100 a landing, and any other red raises nothing.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { gateRun, scratch } from './lib/gate-output.mjs';
import { fakeGh, git, mainSays } from './lib/land-repos.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { CAPS_ONLY, capRaise, raisedText } = await import('../raise-caps.mjs');
const { mergeIntoPilot, sync } = await import('../sync.mjs');
const { afterGreen } = await import('../land-adr.mjs');
const { retiredHits } = await import('../vocabulary.mjs');

const NONE = { spawns: 0, git: 0 };
/** A gate's source with its caps at `spawns` and `gits`. */
const gateText = (spawns, gits) => `/**
 * The most processes a full suite may start.
 * 2026-12-01, the line before.
 */
export const SPAWN_CEILING = ${spawns};
/** The most git processes. */
export const GIT_CEILING = ${gits};
`;
const TEXT = gateText(1000, 900);
/** The gate's own output at `spawns` processes, `gits` of them git, over TEXT's caps unless `caps` says others. */
const output = (t, spawns, gits, caps = {}) => gateRun(t, { git: gits, node: spawns - gits, ceiling: 1000, gitCeiling: 900, ...caps }).out;

test('the limit is 100: at it the cap is raised, past it the raise is refused', (t) => {
  assert.deepEqual(capRaise(output(t, 1100, 5), TEXT, NONE), {
    raises: [{ name: 'SPAWN_CEILING', from: 1000, to: 1121, count: 1100 }],
    spent: { spawns: 100, git: 0 },
  });
  assert.deepEqual(capRaise(output(t, 1101, 5), TEXT, NONE), { refused: 'spawns 1101 is 101 over its cap 1000; a landing raises a cap by at most 100' });
  assert.deepEqual(capRaise(output(t, 1000, 1000), TEXT, NONE), {
    raises: [{ name: 'GIT_CEILING', from: 900, to: 1018, count: 1000 }],
    spent: { spawns: 0, git: 100 },
  });
  assert.deepEqual(capRaise(output(t, 1050, 1001), TEXT, NONE), { refused: 'git 1001 is 101 over its cap 900; a landing raises a cap by at most 100' });
});

test('what an earlier merge of the landing was over counts, each cap on its own', (t) => {
  const spent = { spawns: 60, git: 0 };
  assert.deepEqual(capRaise(output(t, 1040, 960), TEXT, spent), {
    raises: [{ name: 'SPAWN_CEILING', from: 1000, to: 1061, count: 1040 }, { name: 'GIT_CEILING', from: 900, to: 978, count: 960 }],
    spent: { spawns: 100, git: 60 },
  });
  assert.deepEqual(capRaise(output(t, 1041, 5), TEXT, spent), { refused: 'spawns 1041 is 41 over its cap 1000, after 60 earlier in this landing; a landing raises a cap by at most 100' });
});

test("a nested gate's verdict is not read, nor one that is not the run's last word", (t) => {
  const red = output(t, 1050, 5);
  assert.ok(capRaise(red, TEXT, NONE).raises, 'alone it raises');
  assert.ok(capRaise(`${red}npm error Lifecycle script \`test\` failed\nnpm error path C:\\x\n\n`, TEXT, NONE).raises, "npm's own lines follow every red run");
  assert.ok(capRaise(red.replaceAll('\n', '\r\n'), TEXT, NONE).raises);

  const failed = output(t, 1060, 5, { run: { status: 1 } });
  assert.equal(capRaise(red + failed, TEXT, NONE), null, 'before the outer gate');
  assert.equal(capRaise(`${red}✖ the next test\n`, TEXT, NONE), null, 'the outer gate died after it');
  assert.equal(capRaise(output(t, 60, 5, { ceiling: 50 }), TEXT, NONE), null, "a gate with other caps than the tested commit's");
  assert.equal(capRaise(`${CAPS_ONLY}\n`, TEXT, NONE), null, 'no count');
  assert.equal(capRaise('', TEXT, NONE), null);
});

test('no caps, no change', (t) => {
  const red = output(t, 1050, 5);
  assert.equal(capRaise(red, '', NONE), null);
  assert.equal(capRaise(red, 'export const SPAWN_CEILING = 1000;\n', NONE), null, 'one of the two');
});

const RAISES = [{ name: 'SPAWN_CEILING', from: 1000, to: 1071, count: 1050 }, { name: 'GIT_CEILING', from: 900, to: 919, count: 901 }];
const FACTS = { date: '2026-12-26', tip: 'feat/x@1234567', counts: '7000 pass, 0 fail', tests: ['a.test.mjs'] };

test('the dated line names the count, the tests and the likely cause', () => {
  const text = raisedText(TEXT, RAISES, { ...FACTS, tests: ['scripts/test/a.test.mjs', 'deck/test/b */ `$&`.test.mjs', 'c.test.mjs', 'd.test.mjs', 'e.test.mjs'] });
  assert.equal(text, `/**
 * The most processes a full suite may start.
 * 2026-12-01, the line before.
 * 2026-12-26, raised by the landing of feat/x@1234567, 7000 pass, 0 fail: SPAWN_CEILING, count 1050, 50 over 1000; GIT_CEILING, count 901, 1 over 900.
 *   Likely cause: scripts/test/a.test.mjs, deck/test/b/.test.mjs, c.test.mjs and 2 more, which the merge changed.
 *   SPAWN_CEILING is 1050+21; GIT_CEILING is 901+18.
 */
export const SPAWN_CEILING = 1071;
/** The most git processes. */
export const GIT_CEILING = 919;
`);
  assert.deepEqual(retiredHits(text, 'scripts/gate.mjs'), [], 'the fixed words pass the vocabulary guard');

  const one = raisedText(TEXT, RAISES.slice(0, 1), { ...FACTS, counts: null, tests: [] });
  assert.match(one, / \* {3}Likely cause: no test file changed; unattributed\.\n/);
  assert.match(one, /1234567, no test counts: SPAWN_CEILING/);
  assert.match(one, /^export const GIT_CEILING = 900;$/m, 'a cap that was not passed stays');
});

test('the raised gate still parses, whatever stands above its caps', (t) => {
  const real = fs.readFileSync(new URL('../gate.mjs', import.meta.url), 'utf8');
  const bare = 'export const SPAWN_CEILING = 1000;\nexport const GIT_CEILING = 900;\n';
  for (const text of [real, bare, TEXT.replaceAll('\n', '\r\n')]) {
    const [spawns, gits] = ['SPAWN', 'GIT'].map((cap) => Number(new RegExp(`^export const ${cap}_CEILING = (\\d+);`, 'm').exec(text)[1]));
    const raised = raisedText(text, [{ name: 'SPAWN_CEILING', from: spawns, to: spawns + 71, count: spawns + 50 }], FACTS);
    const file = path.join(scratch(t), 'gate.mjs');
    fs.writeFileSync(file, raised);
    execFileSync(process.execPath, ['--check', file]);
    assert.match(raised, new RegExp(`^export const SPAWN_CEILING = ${spawns + 71};\\r?$`, 'm'));
    assert.match(raised, new RegExp(`^export const GIT_CEILING = ${gits};\\r?$`, 'm'));
    assert.match(raised, /^ \* 2026-12-26, raised by the landing of feat\/x@1234567/m);
  }
});

/** Origin's pilot holding a gate with the caps 1000 and 900; `feat/x` adds two tests, `feat/numbered` an ADR; main is one hotfix ahead. */
function build(dir) {
  const adr = '---\nstatus: proposed\ndate: 2026-12-26\ntags: [x]\nsupersedes: []\nsuperseded_by: []\npaths: []\n---\n# It\n\nWe decided it.\n';
  const { origin } = seed(dir, [
    { branch: 'main', files: { 'shared.txt': 'one\n', 'scripts/gate.mjs': TEXT }, message: 'main' },
    { branch: 'pilot', files: { 'pilot.txt': 'pilot\n' }, message: 'pilot' },
    { branch: 'feat/x', from: 'pilot', files: { 'test/b.test.mjs': '\n', 'test/a.test.mjs': '\n', 'x.txt': 'x\n' }, message: 'x' },
    { branch: 'feat/numbered', from: 'pilot', files: { 'docs/adr/NNNN-n.md': adr }, message: 'numbered' },
  ]);
  const clone = (name) => {
    const work = path.join(dir, name);
    git(dir, 'clone', '-q', '-b', `feat/${name}`, origin, work);
    return work;
  };
  return { dir, origin, x: clone('x'), numbered: clone('numbered') };
}
const repos = (t) => gitFixture(t, 'raise-caps', build);

/** Origin's main one hotfix ahead of its pilot. */
function mainAhead({ dir, origin }) {
  const hot = path.join(dir, 'hot');
  git(dir, 'clone', '-q', '-b', 'main', origin, hot);
  fs.writeFileSync(path.join(hot, 'hotfix.txt'), 'hotfix\n');
  git(hot, 'add', '.');
  git(hot, 'commit', '-q', '-m', 'hotfix');
  git(hot, 'push', '-q', 'origin', 'main');
}

/** A test command whose nth run prints `outputs[n]`, a green summary above it, and exits red; `ran()` is how many ran. */
function suite(dir, ...outputs) {
  const [file, ran] = [path.join(dir, 'suite.mjs'), path.join(dir, 'ran')];
  fs.writeFileSync(file, `import fs from 'node:fs';
fs.appendFileSync(${JSON.stringify(ran)}, 'x');
console.log('ℹ pass 10\\nℹ fail 0');
fs.writeSync(1, ${JSON.stringify(outputs)}[fs.readFileSync(${JSON.stringify(ran)}, 'utf8').length - 1]);
process.exitCode = 1;
`);
  return { command: `node "${file}"`, ran: () => (fs.existsSync(ran) ? fs.readFileSync(ran, 'utf8').length : 0) };
}
const merge = (work, test, extra) => mergeIntoPilot({ cwd: work, git: (args) => git(work, ...args), source: git(work, 'rev-parse', 'HEAD'), message: 'Merge it into pilot', test, label: 'feat/x', spent: NONE, ...extra });
const landing = (work, test) => mainSays([], { cwd: work, git: (args) => git(work, ...args), host: fakeGh().host, test });
const capsOf = (origin) => [...git(origin, 'show', 'pilot:scripts/gate.mjs').matchAll(/_CEILING = (\d+)/g)].map(([, cap]) => Number(cap));

test('a caps-only red lands', (t) => {
  const { dir, origin, x } = repos(t);
  const run = suite(dir, output(t, 1050, 901));

  const { sha, raised, spent, counts } = merge(x, run.command);

  assert.deepEqual(raised, RAISES);
  assert.deepEqual(spent, { spawns: 50, git: 1 });
  assert.equal(counts, '10 pass, 0 fail');
  assert.equal(run.ran(), 1);
  assert.equal(git(origin, 'rev-parse', 'pilot'), sha);
  assert.deepEqual(capsOf(origin), [1071, 919]);
  assert.equal(git(origin, 'log', '-1', '--format=%s', 'pilot'), 'Merge it into pilot', 'one merge, no commit beside it');
  assert.equal(git(origin, 'diff', '--name-only', 'pilot^2', 'pilot'), 'scripts/gate.mjs');
  const text = git(origin, 'show', 'pilot:scripts/gate.mjs');
  const tip = git(x, 'rev-parse', '--short=7', 'HEAD');
  assert.match(text, new RegExp(`^ \\* ${new Date().toISOString().slice(0, 10)}, raised by the landing of feat/x@${tip}, 10 pass, 0 fail: `, 'm'));
  assert.match(text, /Likely cause: test\/a\.test\.mjs, test\/b\.test\.mjs, which the merge changed\./);
});

test('a raise and a number land together, a main-cut run included', (t) => {
  const { dir, origin, numbered } = repos(t);

  const landed = merge(numbered, suite(dir, output(t, 1050, 901)).command, { afterGreen });

  assert.deepEqual(landed.adr, { from: 'NNNN-n', to: '0001' });
  assert.deepEqual(capsOf(origin), [1071, 919]);
  assert.equal(git(origin, 'ls-tree', '--name-only', 'pilot', 'docs/adr/'), 'docs/adr/0001-n.md');
  assert.equal(git(origin, 'diff', '--name-only', 'feat/numbered', 'pilot'), 'scripts/gate.mjs', 'the feature takes the number, never the cap');
});

test("main's merge and the feature's each raise, within one limit", (t) => {
  const { dir, origin, x, ...rest } = repos(t);
  mainAhead({ dir, origin, ...rest });
  const run = suite(dir, output(t, 1060, 5), output(t, 1121, 5, { ceiling: 1081 }));

  const { code, out } = landing(x, run.command);

  assert.equal(code, 0, out);
  assert.equal(run.ran(), 2);
  assert.deepEqual(capsOf(origin), [1142, 900]);
  assert.match(out, /^cap raised: SPAWN_CEILING 1000 to 1081, count 1060\ncap raised: SPAWN_CEILING 1081 to 1142, count 1121$/m);
  assert.match(out.trimEnd().split('\n').at(-1), /^main gets pilot: /, 'the main line stays last');
});

test("the feature's merge past what main's left is refused, and main's raise is still said", (t) => {
  const { dir, origin, x, ...rest } = repos(t);
  mainAhead({ dir, origin, ...rest });

  const { code, out } = landing(x, suite(dir, output(t, 1060, 5), output(t, 1122, 5, { ceiling: 1081 })).command);

  assert.equal(code, 1, out);
  assert.match(out, /^cap raised: SPAWN_CEILING 1000 to 1081, count 1060\nNOT landed: spawns 1122 is 41 over its cap 1081, after 60 earlier in this landing; a landing raises a cap by at most 100; log \S+; pilot not pushed$/m);
  assert.deepEqual(capsOf(origin), [1081, 900]);
});

test('another red cause raises nothing, nor does a merge that gives no limit', (t) => {
  const { dir, origin, x } = repos(t);
  const tip = git(origin, 'rev-parse', 'pilot');
  const failed = output(t, 1050, 901, { run: { status: 1 } });
  assert.throws(() => merge(x, suite(dir, failed).command), /^Error: NOT synced: feat\/x merged red: 10 pass, 0 fail; log /);

  fs.rmSync(path.join(dir, 'ran'));
  assert.throws(() => merge(x, suite(dir, output(t, 1050, 901)).command, { spent: undefined }), /merged red: /);

  assert.equal(git(origin, 'rev-parse', 'pilot'), tip);
});

for (const run of ["the feature's merge", "main's merge"]) {
  test(`personal text a commit hook adds to the raised commit is not pushed: ${run}`, (t) => {
    const { dir, origin, x, ...rest } = repos(t);
    if (run === "main's merge") mainAhead({ dir, origin, ...rest });
    const tip = git(origin, 'rev-parse', 'pilot');
    const { command } = suite(dir, output(t, 1050, 901));
    // Installed by the suite's run, as a package's install step does: the tested merge was made before the hook was there.
    const hook = `#!/bin/sh\necho "from ${['C:', 'Users', 'marwick', 'notes'].join('/')}" >> "$1"\n`;
    fs.mkdirSync(path.join(x, '.git/hooks'), { recursive: true });
    fs.appendFileSync(path.join(dir, 'suite.mjs'), `fs.writeFileSync(${JSON.stringify(path.join(x, '.git/hooks/commit-msg'))}, ${JSON.stringify(hook)}, { mode: 0o755 });\n`);

    const land = run === "main's merge" ? () => sync({ cwd: x, git: (args) => git(x, ...args), test: command }) : () => merge(x, command);
    assert.throws(land, /personal text in what it pushes: commit [0-9a-f]{8}:\d+ user folder/);

    assert.equal(git(origin, 'rev-parse', 'pilot'), tip);
  });
}
