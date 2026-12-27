/**
 * The security reviewer installs nothing: a reviewer spawned on any repo must not run a
 * command that downloads a package. `npx eslint . --plugin security` fetched eslint and
 * a plugin on repos that had neither, so it is cut, and `npm audit` runs only when the
 * diff touches an npm manifest or lockfile, an npm lockfile exists and no repository `.npmrc` does.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const AGENT = read('agents/security-reviewer.md');

// Spec 6 (S3): agent configuration gets its own checklist, one report row per item.

// cloudflare-security-audit S1: the diff method replaces the generic checklist; pilot's
// own sections stay, and a field map turns the method's fields into the contract's rows.
const frontmatter = () => AGENT.split('\n---\n')[0];

test('the reviewer preloads the diff method and runs on Opus', () => {
  // lint: frontmatter fields (Interface block; L10)
  const fm = frontmatter();
  assert.match(fm, /^skills: \[pilot:code-review, pilot:security-precedents, pilot:security-diff-method\]$/m);
  assert.match(fm, /^model: opus$/m);
});
