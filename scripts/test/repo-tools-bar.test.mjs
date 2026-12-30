/**
 * repo-tools spec 9: `scripts/repo-tools.mjs` is the one place that names a package manager, a test runner or a lock
 * file for a repository. A scan of the code, comments removed, finds them nowhere else but where they are pilot's own,
 * each with its reason and its count, so one more in a listed file fails too.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LOCK_FILES } from '../repo-tools.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = 'scripts/repo-tools.mjs';

const LISTED = {
  'bin/pilot.mjs': [1, 'the help of `pilot ps`, on the test processes pilot looks for'],
  'deck/blocked-shape.mjs': [3, 'the shapes of refused commands it knows'],
  'deck/call-log.mjs': [4, 'sorts a command an agent ran into a kind'],
  'deck/credential.mjs': [2, 'the names of two token shapes'],
  'deck/doctor.mjs': [1, "pilot's own dependency"],
  'deck/procs.mjs': [1, 'knows a running test process by its arguments'],
  'deck/spawn-root.mjs': [1, "pilot's own dependency"],
  'deck/walkthrough-shape.mjs': [2, 'the words a walkthrough step may start a command with'],
  'scripts/adr-index.mjs': [2, "pilot's own script, named in the file it writes"],
  'scripts/bump.mjs': [1, "pilot's own version files"],
  'scripts/evidence.mjs': [3, "where npm's cache and corepack's home are, kept under a scratch home"],
  'scripts/gate.mjs': [4, "pilot's own test run"],
  'scripts/install-command.mjs': [12, 'installs the `pilot` command itself'],
  'scripts/install-packages.mjs': [4, "reads npm's way of printing an error"],
  'scripts/uninstall.mjs': [1, "removes pilot's own command"],
};

const literal = (text) => text.replace(/[.]/g, '\\.');
const NAMED = new RegExp(
  `${LOCK_FILES.map(literal).join('|')}|\\b(?:npm|npx|pnpm|yarn|bun|corepack|vitest|jest|mocha|pytest|unittest|gradlew)\\b|node --test|['"]--test['"]|\\b(?:cargo|go) test\\b`,
  'g',
);

/** `text` without its comments, its line numbers kept. A block comment is taken only at a line's start: a glob holds `/*` too. */
const code = (text) => text.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, (all) => all.replace(/[^\n]/g, '')).replace(/(^|[ \t])\/\/.*$/gm, '$1');

/** `{ at: 'file:line', name }` for each name in the code of `file`. */
const namesIn = (file, text) =>
  code(text).split('\n').flatMap((line, i) => [...line.matchAll(NAMED)].map(([name]) => ({ file, at: `${file}:${i + 1}`, name })));

/** Every script under the four code folders but the tests, by its path from the root. */
const scripts = () =>
  ['bin', 'deck', 'hooks', 'scripts'].flatMap((dir) =>
    fs.readdirSync(path.join(ROOT, dir), { recursive: true })
      .map((rel) => `${dir}/${rel.replaceAll('\\', '/')}`)
      .filter((rel) => /\.[cm]?js$/.test(rel) && !/(^|\/)(test|node_modules)\//.test(rel)));

/** What breaks the bar in `found`: each name in a file not listed, and each listed file whose count is another. */
function broken(found) {
  const by = Map.groupBy(found.filter(({ file }) => file !== SOURCE), ({ file }) => file);
  const files = new Set([...by.keys(), ...Object.keys(LISTED)]);
  return [...files].flatMap((file) => {
    const names = by.get(file) ?? [];
    const [count] = LISTED[file] ?? [0];
    return names.length === count ? [] : [`${names.map(({ at, name }) => `${at} ${name}`).join(', ') || file}: ${names.length}, listed ${count}`];
  });
}

test('no manager, test runner or lock file is named in code outside the module', () => {
  const found = scripts().flatMap((file) => namesIn(file, fs.readFileSync(path.join(ROOT, file), 'utf8')));
  assert.ok(found.some(({ file }) => file === SOURCE), 'the scan reaches the module');
  assert.deepEqual(broken(found), []);

  const planted = (file, text) => broken([...found, ...namesIn(file, text)]);
  assert.deepEqual(planted('scripts/new.mjs', "// npm ci\nconst glob = 'a/*';\nrun('npm ci');\n"), ['scripts/new.mjs:3 npm: 1, listed 0']);
  assert.match(planted('scripts/bump.mjs', "run('yarn.lock');\n")[0], /scripts\/bump\.mjs:1 yarn\.lock: 2, listed 1$/, 'one more in a listed file');
});
