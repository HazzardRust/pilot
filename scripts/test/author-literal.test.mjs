// author-passthrough S2 (spec 2; L3, L4): every agent definition granting a deck tool
// names the author it passes on every deck call, `"pilot:<frontmatter name>"`, the
// string the harness reports as that agent's agent_type.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { split, listOf } from '../measure-prompt.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DECK_TOOL_PREFIX = 'mcp__plugin_pilot_deck';

/** One row per `agents/*.md` whose `tools:` grants a deck tool; `literal` is null where the body lacks it. */
function authorLiterals(root) {
  const dir = path.join(root, 'agents');
  return fs.readdirSync(dir)
    .filter((file) => file.endsWith('.md'))
    .sort()
    .map((file) => {
      const { front, body } = split(fs.readFileSync(path.join(dir, file), 'utf8'));
      const name = listOf(front, 'name')[0] ?? path.basename(file, '.md');
      const grants = listOf(front, 'tools').filter((tool) => tool.startsWith(DECK_TOOL_PREFIX));
      const want = `pilot:${name}`;
      return { file: `agents/${file}`, name, grants, literal: body.includes(`author: "${want}"`) ? want : null };
    })
    .filter((row) => row.grants.length > 0);
}

const missing = (rows) => rows.filter((row) => row.literal === null).map((row) => row.file);

test('each deck-granted definition names its literal', () => {
  const rows = authorLiterals(ROOT);
  assert.deepEqual(rows.map((row) => row.name), [
    'pilot-architect', 'pilot-auditor', 'pilot-co-pilot', 'pilot-explorer', 'pilot-lander',
    'pilot-opportunity-analyst', 'pilot-problem-analyst', 'pilot-qa', 'pilot-teacher', 'pilot',
  ], 'the deck-granted definitions changed: a new one needs its author line and its name here');
  assert.deepEqual(missing(rows), [], 'these definitions grant a deck tool but name no author literal');
});

test('a definition without its literal fails', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'author-literal-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'agents'));
  fs.writeFileSync(path.join(root, 'agents', 'planted.md'),
    '---\nname: planted\ntools: Read, mcp__plugin_pilot_deck__deck_reply\n---\nReplies on the deck.\n');
  fs.writeFileSync(path.join(root, 'agents', 'named.md'),
    '---\nname: named\ntools: [Read, mcp__plugin_pilot_deck__deck_post]\n---\nPass `author: "pilot:named"` on every deck call.\n');
  fs.writeFileSync(path.join(root, 'agents', 'reader.md'), '---\nname: reader\ntools: Read\n---\nReads.\n');

  const rows = authorLiterals(root);
  assert.deepEqual(rows, [
    { file: 'agents/named.md', name: 'named', grants: ['mcp__plugin_pilot_deck__deck_post'], literal: 'pilot:named' },
    { file: 'agents/planted.md', name: 'planted', grants: ['mcp__plugin_pilot_deck__deck_reply'], literal: null },
  ]);
  assert.deepEqual(missing(rows), ['agents/planted.md']);
});
