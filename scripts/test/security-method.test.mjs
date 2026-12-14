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
  // Only scripts and their markdown ship; any other kind of file is a re-pin to look at.
  for (const file of files) assert.match(file, /\.(?:cjs|md)$/, `${file}: the tree holds .cjs and .md only`);
  // An allowlist, not a denylist: code is what can call out (the markdown names fetch( as a sink, which is prose).
  const ALLOWED = /^(?:(?:node:)?(?:fs|path|crypto|child_process)|\.{1,2}\/[\w./-]+)$/;
  for (const file of files.filter((f) => f.endsWith('.cjs'))) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const [, arg] of text.matchAll(/\brequire\s*\(([^)]*)\)/g)) {
      const literal = /^\s*["']([^"']+)["']\s*$/.exec(arg);
      assert.ok(literal && ALLOWED.test(literal[1]), `${file} requires ${arg.trim()}: only fs, path, crypto, child_process and its own files`);
    }
    assert.doesNotMatch(text, /\bimport\s*\(|^\s*import\s/m, `${file} imports a module`);
    // fetch is an English word in the scripts' help text, so only a call or a reference to the function counts.
    assert.doesNotMatch(text, /\bfetch\(|(?:[=(,][ \t]*|globalThis\s*[.[]\s*["']?)fetch\b(?![-:])|\b(?:XMLHttpRequest|WebSocket|EventSource)\b|process\.binding/, `${file} names a network API`);
    // The scripts start git and nothing else, with no shell (L11).
    assert.doesNotMatch(text, /(?<![.\w])exec\s*\(|\b(?:execSync|execFile|spawn|spawnSync|fork)\s*\(|\bshell\s*:/, `${file} starts a process other than by execFileSync`);
    for (const [call] of text.matchAll(/\bexecFileSync\s*\([^,)]*/g)) {
      assert.match(call, /\(\s*["']git["']$/, `${file}: ${call} starts something other than git`);
    }
  }
});

test('the diff method leaves no placeholder for the host to fill', () => {
  // the host fills {{BUDGET}}; any {{ left means the generation step was skipped
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, METHOD), 'utf8'), /\{\{/);
});
