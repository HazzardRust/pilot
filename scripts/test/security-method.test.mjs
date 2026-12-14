/**
 * The adopted upstream text cannot drift unseen (cloudflare-security-audit spec 7, L4).
 * `vendor/security-method.md` pins each adopted file by sha256 under `## Pinned files`;
 * the upstream's host contract asks a host to "check their hashes" (DIFF-REVIEW.md:163).
 * One changed byte in a pinned file, or a pin that no longer matches, fails here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LEDGER = 'vendor/security-method.md';
const METHOD = 'skills/security-diff-method/SKILL.md';

/** The `| Path | sha256 |` rows under `## Pinned files`, as [path, sha256] pairs. */
function pinnedFiles() {
  const rows = [];
  let inPins = false;
  for (const line of fs.readFileSync(path.join(ROOT, LEDGER), 'utf8').split(/\r?\n/)) {
    if (line.startsWith('## ')) inPins = /^##\s+Pinned files\s*$/.test(line);
    if (!inPins || !line.trim().startsWith('|')) continue;
    const [file, sha] = line.trim().slice(1, -1).split('|').map((c) => c.trim().replace(/^`|`$/g, ''));
    if (file === 'Path' || /^-+$/.test(file)) continue;
    rows.push([file, sha]);
  }
  return rows;
}

const sha256 = (rel) => createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

test('every pinned file hashes to its recorded sha256', () => {
  const pins = pinnedFiles();
  assert.ok(pins.some(([file]) => file === METHOD), `${LEDGER} pins ${METHOD}`);
  for (const [file, sha] of pins) {
    assert.match(sha, /^[0-9a-f]{64}$/, `${file}: a full sha256`);
    assert.equal(sha256(file), sha, `${file} drifted from its pin; regenerate it or move the pin in a reviewed change`);
  }
});

test('the diff method leaves no placeholder for the host to fill', () => {
  // the host fills {{BUDGET}}; any {{ left means the generation step was skipped
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, METHOD), 'utf8'), /\{\{/);
});
