/**
 * The adopted upstream text cannot drift unseen (cloudflare-security-audit spec 2, 7, L4, L11).
 * `vendor/security-method.md` pins each adopted file by sha256 under `## Pinned files`;
 * the upstream's host contract asks a host to "check their hashes" (DIFF-REVIEW.md:163).
 * One changed byte in a pinned file, a file of the method tree with no row, or a pin that no
 * longer matches, fails here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LEDGER = 'vendor/security-method.md';
const METHOD = 'skills/security-diff-method/SKILL.md';
const TREE = 'skills/security-sweep/method';

/** The `| Path | Upstream | sha256 |` rows under `## Pinned files`, as { file, upstream, sha }. */
function pinnedFiles() {
  const rows = [];
  let inPins = false;
  for (const line of fs.readFileSync(path.join(ROOT, LEDGER), 'utf8').split(/\r?\n/)) {
    if (line.startsWith('## ')) inPins = /^##\s+Pinned files\s*$/.test(line);
    if (!inPins || !line.trim().startsWith('|')) continue;
    const cells = line.trim().slice(1, -1).split('|').map((c) => c.trim().replace(/^`|`$/g, ''));
    if (cells[0] === 'Path' || /^-+$/.test(cells[0])) continue;
    rows.push({ file: cells[0], upstream: cells[1], sha: cells[cells.length - 1] });
  }
  return rows;
}

/** Every file under the method tree, repository-relative with forward slashes. */
function treeFiles(dir = TREE) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? treeFiles(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
}

const sha256 = (rel) => createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

test('every pinned file hashes to its recorded sha256', () => {
  const pins = pinnedFiles();
  assert.ok(pins.some(({ file }) => file === METHOD), `${LEDGER} pins ${METHOD}`);
  for (const { file, sha } of pins) {
    assert.match(sha, /^[0-9a-f]{64}$/, `${file}: a full sha256`);
    assert.equal(sha256(file), sha, `${file} drifted from its pin; re-copy it or move the pin in a reviewed change`);
  }
});

test('every file of the method tree has a pinned row, under its own upstream path', () => {
  const pins = new Map(pinnedFiles().map((row) => [row.file, row.upstream]));
  const files = treeFiles();
  assert.ok(files.includes(`${TREE}/unit-review/plan-units.cjs`), 'the planner ships');
  for (const file of files) {
    assert.ok(pins.has(file), `${file} is in the method tree but has no row under ## Pinned files`);
    assert.equal(pins.get(file), file.slice(TREE.length + 1), `${file}: the upstream path is the same path under skills/security-audit/`);
  }
});

test('the diff method is the tree\'s own text', () => {
  // The same generation the ledger's Re-syncing step runs, from the pinned tree rather than a clone.
  const require = createRequire(import.meta.url);
  const method = require(path.join(ROOT, TREE, 'diff-review', 'build-packet.cjs')).hostMethod();
  const classes = require(path.join(ROOT, TREE, 'attack-classes.cjs')).reviewerSection();
  const body = `${method}\n\n${classes}`.split('{{BUDGET}}').join('40') + '\n';
  const skill = fs.readFileSync(path.join(ROOT, METHOD), 'utf8');
  assert.ok(skill.endsWith(body), `${METHOD} ends with hostMethod() and reviewerSection() of the pinned tree`);
});

test('nothing shipped in the method tree can reach the network', () => {
  const files = treeFiles();
  for (const name of ['scan-deps.cjs', 'advise.cjs', 'run-agents.cjs']) {
    assert.ok(!files.some((f) => path.posix.basename(f) === name), `${name} does not ship`);
  }
  // Code is what can call out; the markdown names fetch( as a sink to look for, which is prose.
  for (const file of files.filter((f) => /\.c?js$/.test(f))) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.doesNotMatch(text, /\bfetch\(/, `${file} calls fetch(`);
    assert.doesNotMatch(text, /require\(\s*["'](?:node:)?(?:https?|http2|net|tls|dgram)["']\s*\)/, `${file} loads a network module`);
    assert.doesNotMatch(text, /\bimport\b[^;]*["'](?:node:)?(?:https?|http2|net|tls|dgram)["']/, `${file} imports a network module`);
  }
});

test('the diff method leaves no placeholder for the host to fill', () => {
  // the host fills {{BUDGET}}; any {{ left means the generation step was skipped
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, METHOD), 'utf8'), /\{\{/);
});
