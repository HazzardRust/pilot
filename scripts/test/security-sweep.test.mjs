/**
 * cloudflare-security-audit S3 (spec 5; L3, L10, A4-A6): the shape of the security sweep's skill and
 * its two agents. Structural only: what the skill and the sweeper run must be scripts of the pinned
 * method tree, and never the dependency check or the advise step, which call the network or load it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { frontmatterOf } from './lib/area-file.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TREE = 'skills/security-sweep/method';
const FILES = ['skills/security-sweep/SKILL.md', 'agents/security-sweeper.md', 'agents/sweep-reviewer.md'];

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const field = (rel, key) => new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(frontmatterOf(read(rel)) ?? '')?.[1].trim();

/** Each `$SKILL_DIR/<script>` a file tells its reader to run, as a path inside the pinned tree. */
const scriptsRun = (text) => [...text.matchAll(/\$SKILL_DIR\/([A-Za-z0-9._/-]+\.cjs)/g)].map(([, rel]) => rel);

test('the skill and the sweeper run only scripts the pinned tree holds', () => {
  for (const rel of ['skills/security-sweep/SKILL.md', 'agents/security-sweeper.md']) {
    const scripts = scriptsRun(read(rel));
    assert.ok(scripts.length > 0, `${rel} runs no script of the tree`);
    for (const script of scripts) {
      assert.ok(fs.existsSync(path.join(ROOT, TREE, script)), `${rel} runs ${script}, which ${TREE} does not hold`);
    }
  }
});

test('nothing in the sweep runs the dependency check or the advise step', () => {
  for (const rel of FILES) {
    // lint: forbidden pattern
    assert.doesNotMatch(read(rel), /\$SKILL_DIR\/(deps\/scan-deps|advise)\.cjs/, `${rel} runs a script that calls the network`);
  }
  assert.ok(!fs.existsSync(path.join(ROOT, TREE, 'deps', 'scan-deps.cjs')), 'the dependency check does not ship');
  assert.ok(!fs.existsSync(path.join(ROOT, TREE, 'advise.cjs')), 'the advise step does not ship');
});

test('every agent of the sweep runs on Opus, and the skill is addressable', () => {
  for (const rel of ['agents/security-sweeper.md', 'agents/sweep-reviewer.md']) {
    assert.equal(field(rel, 'model'), 'opus', `${rel} must run on Opus (L10)`);
  }
  assert.equal(field('skills/security-sweep/SKILL.md', 'name'), 'security-sweep');
});
