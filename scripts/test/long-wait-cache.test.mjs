/**
 * long-wait-cache S1 (ADR 0283): the three crew agents that park on long waits ask Claude
 * Code for a 1-hour prompt cache through `experimental.cacheTtl` in their own frontmatter,
 * and every other agent keeps the 5-minute default by carrying no such key.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { read, frontmatterOf, bodyOf } from './lib/area-file.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LONG_WAITERS = ['pilot-qa', 'pilot-architect', 'pilot-co-pilot'];

const agents = fs
  .readdirSync(path.join(ROOT, 'agents'))
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ name: file.slice(0, -3), source: read(`agents/${file}`) }));

/** `experimental.cacheTtl` from a frontmatter: the indented child of a top-level `experimental:` map. */
function cacheTtlOf(source) {
  let inMap = false;
  for (const line of frontmatterOf(source).split('\n')) {
    if (/^\S/.test(line)) inMap = /^experimental:\s*$/.test(line);
    else if (inMap) {
      const child = /^\s+cacheTtl:\s*(\S+)\s*$/.exec(line);
      if (child) return child[1];
    }
  }
  return undefined;
}

test('exactly the long waiters ask for the hour', () => {
  assert.ok(agents.length > LONG_WAITERS.length, 'agents/*.md is read');
  for (const name of LONG_WAITERS) {
    assert.ok(agents.some((agent) => agent.name === name), `agents/${name}.md exists`);
  }
  for (const { name, source } of agents) {
    const expected = LONG_WAITERS.includes(name) ? '1h' : undefined;
    assert.equal(cacheTtlOf(source), expected, `agents/${name}.md experimental.cacheTtl`);
  }
});

test('the key sits inside the map, nowhere else', () => {
  for (const { name, source } of agents) {
    assert.doesNotMatch(frontmatterOf(source), /^cacheTtl:/m, `agents/${name}.md has no top-level cacheTtl`);
    assert.doesNotMatch(bodyOf(source), /cacheTtl/, `agents/${name}.md body has no cacheTtl`);
  }
  for (const name of LONG_WAITERS) {
    const front = frontmatterOf(read(`agents/${name}.md`));
    assert.match(front, /^experimental:\n {2}cacheTtl: 1h$/m, `agents/${name}.md block-form map`);
  }
});
