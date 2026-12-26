// lander S1 (spec 1; L2, L3, L4): lint on the lander's own definition. It never runs `pilot land`
// or pushes, and is granted deck_post but not deck_status. The wording of what it does is not pinned.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { landerArgs } from '../../deck/lander.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lander = () => fs.readFileSync(path.join(ROOT, 'agents', 'pilot-lander.md'), 'utf8');

const frontmatter = (key) => new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(lander())?.[1].trim();

test("the lander's tools line is L9's allow list and nothing more", (t) => {
  // lint: the definition's tools equal the deck's start (deck/lander.mjs): its built-ins and its deck tools, so no
  // SendMessage, Write, Agent or ToolSearch rides in through the definition
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-lander-tools-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const args = landerArgs(path.join(home, 'repo'), home);
  const tools = args[args.indexOf('--tools') + 1].split(',');
  const allowed = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--permission-mode'));
  const expected = [...tools, ...allowed.filter((rule) => rule.startsWith('mcp__'))].sort();
  assert.deepEqual(frontmatter('tools').split(/,\s*/).sort(), expected);
});

test('the lander is granted deck_post', () => {
  // lint: the tools line grants the deck tool the clean tail needs; the deck stamps the run finished (S6 D3, A12)
  assert.match(lander(), /^tools:.*deck__deck_post\b/m, 'the lander is not granted deck_post');
});
