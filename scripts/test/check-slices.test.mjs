/**
 * deep-modules S1 (spec 1; L2-L4): a slice file's Tests lines are seam-first. Each names
 * one Interface symbol and the observable result through it, the file carries one
 * rewrite check, and it stays at or under 120 lines. Every test here goes through
 * `checkSlice` or the `check-slices` CLI, never through its parser.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { behavioursOf, checkSlice, checkSpec } from '../check-slices.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = 'scripts/test/fixtures/slices';
const fixture = (name) => fs.readFileSync(path.join(ROOT, FIXTURES, name), 'utf8');
const cli = (...args) =>
  spawnSync(process.execPath, ['scripts/check-slices.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });

test('the old shape still passes', () => {
  assert.deepEqual(checkSlice(fixture('good.md')), []);
});

test('a test naming no symbol is refused', () => {
  assert.deepEqual(
    checkSlice(fixture('no-symbol.md')).map(({ line, rule }) => ({ line, rule })),
    [{ line: 20, rule: 'tests-shape' }],
  );
  const bulleted = fixture('good.md').replace('3. `an entry', '- `an entry').replace('2. `an', '2) `an');
  assert.deepEqual(
    checkSlice(bulleted).map(({ line, rule }) => ({ line, rule })),
    [{ line: 20, rule: 'tests-shape' }, { line: 21, rule: 'tests-shape' }],
    'a list item in another marker is still a Tests line',
  );
});

test('a symbol absent from the Interface block is refused', () => {
  const problems = checkSlice(fixture('missing-symbol.md'));
  assert.deepEqual(problems.map(({ line, rule }) => ({ line, rule })), [{ line: 20, rule: 'symbol-not-in-interface' }]);
  assert.match(problems[0].message, /`search`/);
});

test('a slice file without a rewrite check is refused', () => {
  assert.deepEqual(checkSlice(fixture('no-rewrite-check.md')).map(({ rule }) => rule), ['rewrite-check']);
});

test('a 121-line slice file is refused', () => {
  assert.deepEqual(
    checkSlice(fixture('too-long.md')).map(({ line, rule }) => ({ line, rule })),
    [{ line: 121, rule: 'length' }],
  );
});

const rules = (text) => checkSlice(text).map(({ line, rule }) => ({ line, rule }));

test('a fenced `## ` line inside the Interface block neither ends it nor opens a section', () => {
  assert.deepEqual(checkSlice(fixture('good.md').replace(/```\r?\nlookup\(/, '```\n## Tests\nlookup(')), []);
});

test('a symbol matches only as a whole token', () => {
  const text = fixture('missing-symbol.md').replace('lookup(word: string): Entry | null', '$&\nsearchAll(q: string): Entry[]');
  assert.deepEqual(rules(text), [{ line: 21, rule: 'symbol-not-in-interface' }], '`search` is not `searchAll`');
});

test('a slice file with no Tests section is refused', () => {
  const text = fixture('good.md').replace(/## Tests\r?\n[\s\S]*?\r?\n\r?\n(?=Rewrite check:)/, '');
  assert.deepEqual(rules(text), [{ line: 1, rule: 'tests-shape' }]);
});

test('two rewrite checks are refused at the second', () => {
  const text = `${fixture('good.md').trimEnd()}\nRewrite check: a second one.`;
  assert.deepEqual(rules(text), [{ line: 25, rule: 'rewrite-check' }]);
});

// crew-tests-behaviour S2 (spec 3, 5, 7; A1): a slice file names what its tests miss.
const MISSES = /^Misses:.*\r?\n/m;

test('a slice file without Misses is refused', () => {
  assert.deepEqual(rules(fixture('good.md').replace(MISSES, '')), [{ line: 17, rule: 'misses' }], 'at the Tests heading');
});

test('two Misses lines are refused', () => {
  const text = `${fixture('good.md').trimEnd()}\nMisses: a second one.`;
  assert.deepEqual(rules(text), [{ line: 25, rule: 'misses' }]);
});

test('a fenced Misses does not count', () => {
  const text = fixture('good.md').replace(MISSES, '').replace(/```\r?\nlookup\(/, '```\nMisses: fenced.\nlookup(');
  assert.deepEqual(rules(text).map(({ rule }) => rule), ['misses']);
});

test('a slice file of exactly 120 lines passes', () => {
  const good = fixture('good.md').trimEnd().split(/\r?\n/);
  const padded = [...good.slice(0, 3), ...Array(120 - good.length).fill('Notes.'), ...good.slice(3)];
  assert.equal(padded.length, 120);
  assert.deepEqual(checkSlice(padded.join('\n')), []);
});

test('the CLI exits 2 with no path and with a path that is not there', () => {
  const none = cli();
  assert.equal(none.status, 2, none.stdout + none.stderr);
  assert.match(none.stderr, /^usage:/);
  const missing = cli(`${FIXTURES}/not-there.md`);
  assert.equal(missing.status, 2, missing.stdout + missing.stderr);
  assert.match(missing.stderr, /not-there\.md/);
});

test('the CLI exits 1 and names each problem', () => {
  const { status, stdout } = cli(FIXTURES);
  assert.equal(status, 1, stdout);
  const lines = stdout.trim().split(/\r?\n/);
  assert.equal(lines.length, 7, stdout);
  for (const [file, rule] of [
    ['missing-picture.md:5', 'look-picture'],
    ['missing-symbol.md:20', 'symbol-not-in-interface'],
    ['no-kind.md:19', 'behaviour-kind'],
    ['no-rewrite-check.md:', 'rewrite-check'],
    ['test-no-symbol.md:18', 'behaviour-symbol'],
    ['no-symbol.md:20', 'tests-shape'],
    ['too-long.md:121', 'length'],
  ]) {
    assert.ok(
      lines.some((line) => line.includes(file) && line.includes(` ${rule} `)),
      `no "${file} ${rule}" line in:\n${stdout}`,
    );
  }
});

// design-docs-only S4 (spec 5, 7; L8): every blocker in the header's `after:` names what it shares.
const withAfter = (after) => fixture('good.md').replace(/after: .*/, `after: ${after}`);
const afterReason = (text) => checkSlice(text).filter(({ rule }) => rule === 'after-reason');

test('a bare blocker is refused', () => {
  assert.deepEqual(
    afterReason(withAfter('S1')).map(({ line, rule }) => ({ line, rule })),
    [{ line: 3, rule: 'after-reason' }],
  );
  assert.deepEqual(afterReason(withAfter('S1 ()')).length, 1, 'an empty () is no reason');
});

test('a reasoned blocker passes', () => {
  assert.deepEqual(afterReason(withAfter('S1 (scripts/x.mjs), S2 (`pilotLineage`)')), []);
  assert.deepEqual(afterReason(withAfter('S1 (`app/(app)/editor`, its route)')), [], 'a reason may hold brackets and commas');
});

test('no blocker passes', () => {
  assert.deepEqual(checkSlice(withAfter('–')), []);
});

test('one bare blocker among reasoned ones is named', () => {
  const problems = afterReason(withAfter('S1 (a), S2'));
  assert.equal(problems.length, 1);
  assert.match(problems[0].message, /`S2`/);
  assert.doesNotMatch(problems[0].message, /`S1/);
});

test("the skill's worked example passes", () => {
  const { status, stdout, stderr } = cli('skills/vertical-slicing/SKILL.md');
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /^1 slice file\(s\) checked/);
});

// red-lands-on-pilot S2 (spec 2; L6): a wait on another ticket's PR is not a blocker.
const afterRules = (text) => checkSlice(text).filter(({ rule }) => rule.startsWith('after-'));

test('a PR wait in after is refused as after-ticket', () => {
  const problems = afterRules(withAfter('S3 (x), #445 on pilot'));
  assert.deepEqual(problems.map(({ line, rule }) => ({ line, rule })), [{ line: 3, rule: 'after-ticket' }]);
  assert.match(problems[0].message, /`#445 on pilot` waits on another ticket's PR/);
});

test('a bare S<n> still reads after-reason', () => {
  assert.deepEqual(afterRules(withAfter('S3')).map(({ rule }) => rule), ['after-reason']);
});

test('a reasoned slice blocker passes', () => {
  assert.deepEqual(afterRules(withAfter('S3 (deck/store.mjs)')), []);
});

// cheaper-crew S3 (spec 6; L2): a slice header carries `Model: sonnet|opus — <reason>`.
const MODEL = /^Model: .*\r?\n/m;
const withModel = (line) => fixture('good.md').replace(MODEL, `${line}\n`);
const modelLine = (text) => checkSlice(text).filter(({ rule }) => rule === 'model-line');

test('a slice without a Model line is refused', () => {
  const problems = checkSlice(fixture('good.md').replace(MODEL, '\n'));
  assert.deepEqual(problems.map(({ rule }) => rule), ['model-line']);
  assert.match(problems[0].message, /Model: sonnet\|opus — <reason>/);
});

test('a Model line with no reason is refused', () => {
  for (const line of ['Model: sonnet', 'Model: opus —', 'Model: haiku — cheap', 'Model: Sonnet — precise', 'Model: sonnet - precise']) {
    assert.equal(modelLine(withModel(line)).length, 1, line);
  }
  const fenced = fixture('good.md').replace(MODEL, '\n').replace('```\nlookup(', '```\nModel: opus — fenced\nlookup(');
  assert.equal(modelLine(fenced).length, 1, 'a Model line inside a fence is not the header');
  const late = `${fixture('good.md').replace(MODEL, '\n').trimEnd()}\nModel: opus — below the header`;
  assert.equal(modelLine(late).length, 1, 'a Model line after ## Files owned is not the header');
});

test('sonnet and opus with reasons pass', () => {
  assert.deepEqual(modelLine(withModel('Model: sonnet — the brief leaves no choice open.')), []);
  assert.deepEqual(modelLine(withModel('Model: opus — `agents/` hits the security trigger (A2).')), []);
});

// cloudflare-security-audit S5 (spec 8): security is reviewed once per feature, so a slice's
// Reviewers line need not name the security reviewer, whatever its model.
test('a sonnet slice with no security reviewer passes', () => {
  const sliceText = fixture('good.md').replace(MODEL, 'Reviewers: `pilot:typescript-reviewer`\nModel: sonnet — the brief leaves no choice open.\n');
  assert.deepEqual(checkSlice(sliceText), []);
});

// spec-first S1 (spec 3, 8; L1, L5): a slice file lists behaviours, each with the kind of evidence it takes.
const TEST_LINE = /^1\. .*\(test\).*\r?\n/m;

test('a behaviours slice passes', () => {
  assert.deepEqual(checkSlice(fixture('behaviours.md')), []);
});

test('a behaviour with no kind is refused', () => {
  const problems = checkSlice(fixture('no-kind.md'));
  assert.deepEqual(problems.map(({ line, rule }) => ({ line, rule })), [{ line: 19, rule: 'behaviour-kind' }]);
  const unknown = fixture('behaviours.md').replace('(look)', '(screenshot)');
  assert.deepEqual(rules(unknown), [{ line: 23, rule: 'behaviour-kind' }], 'a kind outside test, run, look, read');
  const empty = fixture('behaviours.md').replace(/^\d\. .*\r?\n/gm, '');
  assert.deepEqual(rules(empty), [{ line: 20, rule: 'behaviour-kind' }], 'a Behaviours section with no lines');
});

test('a test behaviour names an Interface symbol', () => {
  assert.deepEqual(rules(fixture('test-no-symbol.md')), [{ line: 18, rule: 'behaviour-symbol' }]);
  const absent = fixture('behaviours.md').replace('(test): `lookup`', '(test): `search`');
  assert.deepEqual(rules(absent), [{ line: 22, rule: 'symbol-not-in-interface' }], 'the symbol must stand in the Interface block');
});

test('a Rewrite check is needed only beside a test behaviour', () => {
  const REWRITE = /^Rewrite check:.*\r?\n/m;
  assert.deepEqual(rules(fixture('behaviours.md').replace(TEST_LINE, '').replace(REWRITE, '')), []);
  assert.deepEqual(rules(fixture('behaviours.md').replace(REWRITE, '')).map(({ rule }) => rule), ['rewrite-check']);
  assert.deepEqual(rules(fixture('behaviours.md').replace(MISSES, '')).map(({ rule }) => rule), ['misses'], 'Misses stays on every slice');
});

// picture-first S5 (spec 5; A5): a slice with a `look` behaviour carries its picture, fonts and colours in its header.
const LOOK_LINES = /^(?:Picture|Fonts|Colour means):.*\r?\n/gm;
const withLook = (...lines) => fixture('behaviours.md').replace(LOOK_LINES, '').replace(/^Model: .*\r?\n/m, (model) => `${model}${lines.map((line) => `${line}\n`).join('')}`);
const FONTS = 'Fonts: one serif';
const COLOUR = 'Colour means: nothing';
const PICTURE = 'Picture: word page: ../pictures/word-page.png';
const lookPicture = (text, options) => checkSlice(text, options).map(({ line, rule, message }) => {
  assert.equal(rule, 'look-picture', message);
  return `${line} ${message}`;
});
const refused = (found, ...patterns) => {
  assert.equal(found.length, patterns.length, found.join('\n'));
  patterns.forEach((pattern, i) => assert.match(found[i], pattern));
};

test('a look behaviour with no picture is refused', () => {
  refused(lookPicture(withLook()), /^1 .*"Picture: <screen>/, /^1 .*"Fonts: /, /^1 .*"Colour means: /);
  refused(lookPicture(withLook(FONTS, COLOUR)), /"Picture: <screen>/);
  refused(lookPicture(withLook(PICTURE, COLOUR)), /"Fonts: /);
  refused(lookPicture(withLook(PICTURE, FONTS, 'Colour means:')), /"Colour means: /);
  const below = `${withLook(FONTS, COLOUR).trimEnd()}\n${PICTURE}\n`;
  refused(lookPicture(below), /"Picture: <screen>/);
});

test('a picture that does not exist is refused', () => {
  const asked = [];
  const exists = (file) => {
    asked.push(file);
    return file !== '../pictures/list.png';
  };
  const two = withLook(PICTURE, 'Picture: list: narrow: ../pictures/list.png', FONTS, COLOUR);
  refused(lookPicture(two, { exists }), /^6 .*`\.\.\/pictures\/list\.png`/);
  assert.deepEqual(asked, ['../pictures/word-page.png', '../pictures/list.png']);
  assert.deepEqual(checkSlice(two), [], 'with no lookup given, none is made');
  for (const value of ['the side bar in VS Code', 'word page: C:/pictures/a.png', 'word page: ../pictures/../a.png', '../pictures/a.png', '']) {
    refused(lookPicture(withLook(`Picture: ${value}`, FONTS, COLOUR), { exists: () => true }), /^5 does not read "Picture: /);
  }
});

test('a slice with no look behaviour owes nothing', () => {
  assert.deepEqual(checkSlice(withLook().replace(/^2\. .*\(look\).*\r?\n/m, ''), { exists: () => false }), []);
});

test('a reason stands in for a picture', () => {
  const exists = () => false;
  assert.deepEqual(checkSlice(withLook('Picture: none, the look is a plot nobody drew before'), { exists }), []);
  for (const bare of ['Picture: none', 'Picture: none,', 'Picture: none because']) {
    refused(lookPicture(withLook(bare), { exists }), /^5 "Picture: none" owes a reason/);
  }
  refused(lookPicture(withLook(PICTURE, 'Picture: none, no other screen changes')), /"Fonts: /, /"Colour means: /);
});

// picture-first S8 (spec 5, 9): a slice with a `look` behaviour carries its share of the plan's functions.
const withFunctions = (...lines) => fixture('behaviours.md').replace(/^Functions: .*\r?\n/m, lines.map((line) => `${line}\n`).join(''));
const slicesFunctions = (text, options) => checkSlice(text, options).map(({ line, rule, message }) => {
  assert.equal(rule, 'slice-functions', message);
  return `${line} ${message}`;
});

test('a look slice carries its share of the functions', () => {
  refused(slicesFunctions(withFunctions()), /^1 .*`look` behaviour needs a "Functions: F1, F3-F5"/);
  for (const bad of ['', ' none', ' none,', ' none because', ' the save button', ' F1 and F2']) {
    refused(slicesFunctions(withFunctions(`Functions:${bad}`)), /^8 does not read "Functions: /);
  }
  refused(slicesFunctions(withFunctions('Functions: F1', 'Functions: F2')), /^9 a second "Functions:" line/);
  assert.deepEqual(checkSlice(withFunctions('Functions: none, the page is new')), []);
  const unlooked = withFunctions().replace(LOOK_LINES, '').replace(/^2\. .*\(look\).*\r?\n/m, '');
  assert.deepEqual(checkSlice(unlooked, { given: [] }), [], 'a slice with no look behaviour owes none');
  refused(slicesFunctions(unlooked, { given: ['F2'] }), /^1 .*gives this slice F2/);
});

test('a slice lists the functions its plan gives it, and no other', () => {
  const given = ['F1', 'F3', 'F4'];
  assert.deepEqual(checkSlice(withFunctions('Functions: F1, F3-F4'), { given }), []);
  refused(slicesFunctions(withFunctions('Functions: F1, F3'), { given }), /^8 .*gives this slice F4,/);
  refused(slicesFunctions(withFunctions('Functions: F1, F3-F5'), { given }), /^8 .*lists F5, which/);
  refused(slicesFunctions(withFunctions('Functions: none, nothing to keep'), { given }), /gives this slice F1, F3, F4,/);
});

test('behaviours are read in order with their kind', () => {
  assert.deepEqual(
    behavioursOf(fixture('behaviours.md')),
    [
      { n: 1, kind: 'test', symbol: 'lookup' },
      { n: 2, kind: 'look', symbol: undefined },
      { n: 3, kind: 'run', symbol: undefined },
      { n: 4, kind: 'read', symbol: undefined },
    ],
  );
  assert.deepEqual(behavioursOf(fixture('good.md')), [], 'the old shape has no behaviours');
  assert.deepEqual(behavioursOf(''), []);
});

/** edge-cases-in-plans S1 (spec 13): a plan whose §2.1 rows hold no numeral outside code. */
const edgePlan = (line2) =>
  [
    '# t', '', '## Overview', '', '- **What changes**: the deck pauses a ticket that waits too long.', '',
    '## 2. Spec', '', '| # | Behaviour | Bar |', '| --- | --- | --- |',
    '| 1 | A ticket pauses after 20 minutes. practitioner: an on-call engineer | Test: 1 of 1 |',
    `| 2 | ${line2} | Read it. |`, '',
    '### 2.1 Edge cases', '',
    '| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    '| E1 | `1` | empty | no ticket at all | the rail | nothing waits | post a ticket | S1 | test |',
    '| E2 | `1` | repeated | the same ticket twice | the rail | already paused | carry on | S1 | test |',
    '| E3 | `1` | failure halfway | the clock stops | the log | the clock is down | restart it | S1 | look |', '',
    'None found: 2; categories tried: empty.', '',
    '### 2.2 Functions', '', 'No screen: the pause is a rule.', '',
    '## 6. Assumed decisions', '', 'red team: none found.', '',
    '## 8. Slices', '', '| Slice | Spec |', '| --- | --- |', '| S1 pause | 1 |', '',
  ].join('\n');

test('edge rows need no bar', () => {
  assert.deepEqual(checkSpec(edgePlan('A paused ticket shows within 5 seconds.')), []);
  assert.deepEqual(
    checkSpec(edgePlan('It works.')).map(({ line, rule }) => ({ line, rule })),
    [{ line: 12, rule: 'spec-bar' }],
    'a §2 spec line with no bar is still flagged',
  );
});

/**
 * build-in-layers S3 (spec 2, 3, 4, 9): a plan whose §8 states its size gives each split a reason. `rows` are the
 * table's cells below; a null `size` is a plan signed before the size line.
 */
const HEAD = ['Slice', 'Title', 'Spec', 'Files owned', 'After', 'Why separate', 'Reviewers', 'File'];
const layerPlan = (size, rows) => {
  const table = [HEAD, HEAD.map(() => '---'), ...rows.map(([id, files, after, why]) => [id, 'a part', '1', files, after, why, '–', `[${id}](slices/${id}.md)`])];
  const [spec] = edgePlan('A paused ticket shows within 5 seconds.').split('## 8. Slices');
  return [`${spec}## 8. Slices`, '', ...(size === null ? [] : [`Expected size: ${size}`, '']), ...table.map((row) => `| ${row.join(' | ')} |`), ''].join('\n');
};
const SHELL = ['S1', '`web/shell.tsx`, `web/session.ts`', '–', 'shared part: the shell and session both pages use'];
const LIST = ['S2', '`web/list/`, tests', 'S1 (`web/shell.tsx`)', 'too big: both pages in one go pass 800 lines'];
const EDITOR = ['S3', '`web/editor/`, tests', 'S1 (`web/shell.tsx`)', 'Too big: the same'];
const JOIN = ['S4', '`web/list/open.ts`, `web/editor/open.ts`', 'S2 (`openDraft`), S3 (`openDraft`)', 'join: the list opens the editor'];
const TWO_PAGES = [SHELL, LIST, EDITOR, JOIN];
const TWO_PAGES_SIZE = '1,600 changed lines in 2 layers and 2 slices';
const but = (row, change) => Object.assign([...row], change);
const splits = (size, rows) => checkSpec(layerPlan(size, rows)).filter(({ rule }) => rule.startsWith('split-'));
const splitRules = (size, rows) => splits(size, rows).map(({ rule }) => rule);

test('a split says why', () => {
  assert.deepEqual(splits(TWO_PAGES_SIZE, TWO_PAGES), [], 'a good two-page plan');
  assert.deepEqual(splits('640 changed lines in 1 layer', [but(SHELL, { 3: '' })]), [], 'one part needs no reason');
  for (const why of ['', '–', 'it is a page', 'joined work', 'not too big']) {
    const problems = splits(TWO_PAGES_SIZE, [SHELL, LIST, but(EDITOR, { 3: why }), JOIN]);
    assert.deepEqual(problems.map(({ rule }) => rule), ['split-reason'], `"${why}"`);
    assert.match(problems[0].message, /S3.*too big.*independent.*risky first.*shared part.*join/);
  }
  const noColumn = layerPlan(TWO_PAGES_SIZE, TWO_PAGES).replace('Why separate', 'Notes');
  assert.deepEqual(checkSpec(noColumn).map(({ rule }) => rule), Array(4).fill('split-reason'), 'a table with no such column');
});

test('a shared part is waited for', () => {
  const alone = splits('1,600 changed lines in 2 layers and 1 slice', [SHELL, but(LIST, { 2: '–' }), but(EDITOR, { 2: '–' })]);
  assert.deepEqual(alone.map(({ rule }) => rule), ['split-shared']);
  assert.match(alone[0].message, /S1/);
  const oneBlocker = splits(TWO_PAGES_SIZE, [SHELL, LIST, EDITOR, but(JOIN, { 1: '`web/list/open.ts`', 2: 'S2 (`openDraft`, S3 later)' })]);
  assert.deepEqual(oneBlocker.map(({ rule }) => rule), ['split-join'], 'a part named only inside a reason is no blocker');
  assert.match(oneBlocker[0].message, /S4/);
});

test('side-by-side parts share no file', () => {
  const same = splits(TWO_PAGES_SIZE, [SHELL, LIST, but(EDITOR, { 1: '`web/editor/`, `web/list/`' }), JOIN]);
  assert.deepEqual(same.map(({ rule }) => rule), ['split-files']);
  assert.match(same[0].message, /S2.*S3.*`web\/list\/`/);
  for (const inside of ['web/list/row.tsx', './web/list/row.tsx', 'web\\list\\row.tsx']) {
    const problems = splits(TWO_PAGES_SIZE, [SHELL, LIST, but(EDITOR, { 1: `\`${inside}\`` }), JOIN]);
    assert.deepEqual(problems.map(({ rule }) => rule), ['split-files'], inside);
    assert.ok(problems[0].message.includes(inside), problems[0].message);
  }
  assert.deepEqual(splitRules(TWO_PAGES_SIZE, [SHELL, LIST, but(EDITOR, { 1: '`web/list.css`, `web/listing/a.ts`' }), JOIN]), [], 'a longer name is another file');
  const after = but(EDITOR, { 1: '`web/list/row.tsx`', 2: 'S2 (`web/list/row.tsx`)' });
  assert.deepEqual(splitRules(TWO_PAGES_SIZE, [SHELL, LIST, after, but(JOIN, { 1: '`web/shell.tsx`' })]), [], 'one after the other, directly or through a third');
});

test('the counts agree', () => {
  const pair = [SHELL, LIST];
  assert.deepEqual(splits('900 changed lines in 1 layer and 1 slice', pair), []);
  const problems = splits('900 changed lines in 2 layers', pair);
  assert.deepEqual(problems.map(({ rule }) => rule), ['split-count']);
  assert.match(problems[0].message, /1 layer, 1 slice/);
  assert.deepEqual(splitRules('900 changed lines in 2 layers', [LIST]), ['split-count'], 'fewer parts than stated');
  assert.deepEqual(splitRules('about 900 lines in 1 layer', [LIST]), ['split-count'], 'a size line nobody can read');
  assert.deepEqual(splitRules('900 changed lines in 1 layer', []), ['split-count'], 'no part listed');
});

test('a plan the architect wrote is read as it stands', () => {
  // §8 of the two-page plan the changed architect returned in S3's behaviour 6, unedited.
  const [rest] = edgePlan('A paused ticket shows within 5 seconds.').split('## 8. Slices');
  const written = rest + fs.readFileSync(path.join(ROOT, 'scripts/test/fixtures/spec/two-page-slices.md'), 'utf8');
  const found = (markdown) => checkSpec(markdown).map(({ rule }) => rule);
  assert.deepEqual(found(written), []);
  assert.deepEqual(found(written.replace('`lib/csv.mjs`', '`lib/bookings.mjs`')), ['split-files']);
  assert.deepEqual(found(written.replace('2 layers and 1 slice', '3 layers')), ['split-count']);
});

test('an old plan still passes', () => {
  const rows = [but(SHELL, { 3: '' }), but(LIST, { 2: '–', 3: '' }), but(EDITOR, { 1: '`web/list/`', 3: '' })];
  assert.deepEqual(splits(null, rows), []);
  const quoted = layerPlan(null, rows).replace('## 8. Slices\n', '## 8. Slices\n\n```\nExpected size: 1 changed line in 1 layer\n```\n');
  assert.deepEqual(checkSpec(quoted), [], 'a fenced size line states nothing');
});

test('a plan silent about its functions is refused', () => {
  const plan = edgePlan('A paused ticket shows within 5 seconds.').replace(/^No screen: .*$/m, 'No screen:');
  assert.deepEqual(checkSpec(plan).map(({ line, rule }) => ({ line, rule })), [{ line: 26, rule: 'function-list' }]);
});

test('an edge-case gap is named at its row', () => {
  const plan = edgePlan('A paused ticket shows within 5 seconds.').replace('| already paused |', '|  |');
  const problems = checkSpec(plan);
  assert.deepEqual(problems.map(({ line, rule }) => ({ line, rule })), [{ line: 19, rule: 'edge-case' }]);
  assert.match(problems[0].message, /E2.*What it says/);
});
