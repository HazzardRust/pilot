/**
 * Nothing expects a committed plan (private-run-files spec 2): a run's files are in the run folder, so only code that
 * still serves old-style runs may name `docs/design`, and a plan is read where `planRef` says, never at a sha joined by hand.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHIPPED = ['agents', 'skills', 'hooks', 'deck', 'scripts', 'bin'];
const SKIPPED = new Set(['test', 'tests', 'node_modules', 'target']);

/** The files that may still name `docs/design`: each does something for an old-style run that a new one does not need. */
const OLD_RUN_READERS = [
  'bin/pilot.mjs', // help: what `plan dir`, `save` and `move` do with an old-style run
  'deck/analytics.mjs', // reads the committed record first, then the run folder's
  'deck/doctor.mjs', // the slugs an open ticket's body names, in either layout
  'deck/recut.mjs', // the folder of a plan signed in the repository
  'deck/replan.mjs', // takes a plan of either layout
  'deck/run-compare.mjs', // the committed records of past runs, beside the run store's
  'deck/server-tools.mjs', // writes an old-style run's record into its worktree
  'deck/ticket-shape.mjs', // a ticket may name a plan of either layout
  'scripts/audit-spend.mjs', // the committed records, beside the run store's
  'scripts/checks.mjs', // F10: a landing stands on the checks before a record-only commit
  'scripts/feature-pr.mjs', // an old-style run's pull request, read at the branch's tip
  'scripts/glossary-diff.mjs', // F10: a committed plan is no use of a term
  'scripts/glossary-stale.mjs', // F10: the same
  'scripts/integrate.mjs', // keeps the committed record out of a reset
  'scripts/merge-generated.mjs', // F10: settles a conflict in a committed record
  'scripts/personal.mjs', // an old-style run's own folder is not read for personal text
  'scripts/plan-home.mjs', // the one place that tells the two layouts apart
  'scripts/plan-move.mjs', // moves finished old-style runs out
  'scripts/release.mjs', // the release line of a plan the branch holds
  'scripts/test-ledger.mjs', // F10: a committed record is not part of the tested tree
  'scripts/vocabulary-exempt.txt', // F10: old folders exempt by name
  'scripts/vocabulary.mjs', // F10: a committed record is not prose
  'scripts/worktree-remove.mjs', // F10: a changed committed record is not unsaved work
  'scripts/worktrees.mjs', // where an old-style run's record is
];

/** The one other mention: the user has reference pictures committed here (picture-first A4), the plan itself is not (ADR 0303). */
const PICTURES = { file: 'skills/ui-design/screen-plan.md', folder: 'docs/design/<slug>/pictures/' };

// As a path or a glob, in a pattern with its slash escaped, and as parts joined.
const NAMED = /docs(?:\\?\/|\\\\)design|(['"`])docs\1\s*,\s*(['"`])design\2/;
const JOINED = /\$\{[^}]*(?:sha|tip|head|version)[^}]*\}:\$\{[^}]*artefact|(?:sha|tip|head|version)\w*\s*\+\s*(['"`]):\1\s*\+\s*[\w.]*artefact|<\w*(?:sha|tip|head|version)\w*>:<artefact>/i;

/** `text` less its comment lines where `file` is code: they tell history, and expect nothing. */
const expecting = (file, text) => (/\.(?:[cm]?js|rs)$/.test(file)
  ? text.split('\n').filter((line) => !/^\s*(?:\/?\*|\/\/)/.test(line)).join('\n')
  : text);

/** How many lines after a `planRef` call a join is taken to use its answer: the farthest today is 11. */
const NEAR = 12;

/** What `text`, the contents of `file`, expects of a committed plan, or null. A join is fine on what a `planRef` call just answered. */
function expects(file, text) {
  const said = expecting(file, text);
  if (NAMED.test(said)) return 'names docs/design';
  const lines = said.split('\n');
  const byHand = lines.some((line, at) => JOINED.test(line)
    && (/\bplan\.sha\b/.test(line) || !lines.slice(Math.max(0, at - NEAR), at + 1).some((near) => /\bplanRef\w*\(/.test(near))));
  return byHand ? 'joins a sha to an artefact' : null;
}

function filesUnder(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const at = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : filesUnder(at);
    return /\.(?:md|[cm]?js|json|txt|html|rs)$/.test(entry.name) ? [at] : [];
  });
}

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('nothing else expects committed plans', () => {
  const found = SHIPPED.flatMap(filesUnder)
    .filter((file) => !OLD_RUN_READERS.includes(file))
    .map((file) => [file, expects(file, file === PICTURES.file ? read(file).replaceAll(PICTURES.folder, '') : read(file))])
    .filter(([, why]) => why !== null);
  assert.deepEqual(found, []);
});

test('each old-run reader still names the old folder', () => {
  assert.deepEqual(OLD_RUN_READERS.filter((file) => !NAMED.test(read(file))), []);
  assert.ok(read(PICTURES.file).includes(PICTURES.folder), 'the pictures exception is no longer used');
});

test('each spelling and each join is seen, and a comment is not', () => {
  const seen = [
    ['a.md', 'Read `docs/design/<slug>/brief.md` first'],
    ['a.mjs', "const RECORDS = ':(glob)docs/design/*/run.json';"],
    ['a.mjs', "path.join(cwd, 'docs', 'design', slug)"],
    ['a.mjs', 'const RECORD = /^docs\\/design\\/x$/;'],
    ['a.mjs', "'C:\\\\r\\\\docs\\\\design\\\\x'"],
    ['a.mjs', 'git(`${plan.sha}:${plan.artefact}`)'],
    ['a.mjs', "git(sha + ':' + plan.artefact)"],
    ['a.md', '`git show <sha>:<artefact>`'],
    ['a.mjs', `planRef(x);${'\n'.repeat(NEAR + 1)}git(\`\${sha}:\${artefact}\`)`],
    ['a.mjs', 'const ref = planRef(x); git(`${plan.sha}:${plan.artefact}`)'],
  ];
  assert.deepEqual(seen.filter(([file, text]) => expects(file, text) === null), []);
  const passed = [
    ['a.mjs', ' * kept under docs/design/ once'],
    ['a.mjs', 'const { sha, artefact } = planRef(x); git(`${sha}:${artefact}`)'],
    ['a.md', 'vendored from codebase-design/DEEPENING.md'],
    ['a.mjs', ''],
  ];
  assert.deepEqual(passed.filter(([file, text]) => expects(file, text) !== null), []);
});
