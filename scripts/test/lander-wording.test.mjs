// lander S1 (spec 1; L2, L3, L4): lint on the lander's own definition. It never runs `pilot land`
// or pushes, and is granted deck_post and deck_status. The wording of what it does is not pinned.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { landerArgs } from '../../deck/lander.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lander = () => fs.readFileSync(path.join(ROOT, 'agents', 'pilot-lander.md'), 'utf8');

test('the lander never pushes pilot', () => {
  const text = lander();
  // lint: the lander runs no `pilot land` command line and holds no git push grant
  assert.doesNotMatch(text, /^\s*(?:[$>]\s*)?(?:node\s+\S+\s+)?pilot land\b/m, 'the lander runs no `pilot land` command line');
  assert.doesNotMatch(text, /Bash\(git push/, 'no git push grant');
});

const frontmatter = (key) => new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(lander())?.[1].trim();

test('the definition says Sonnet and the loop', () => {
  // lint: the model line, and the loop's two structural words: the lander waits with deck_wait and speaks to the
  // pilot only through the `Needs attention:` reply the deck seq's (deck/store-items.mjs addPilotMessage)
  assert.equal(frontmatter('model'), 'sonnet');
  assert.match(lander(), /deck_wait/, 'the loop waits with deck_wait');
  assert.match(lander(), /`Needs attention:/, 'the loop names its one word to the pilot');
  for (const heading of ['Brief', 'The loop', 'Needs attention', 'Never mid-merge', 'Push shapes']) {
    assert.match(lander(), new RegExp(`\\n## ${heading}\\n`), `agents/pilot-lander.md lost its ## ${heading} heading`);
  }
});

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

test('the lander is granted deck_post and deck_status', () => {
  // lint: the tools line grants the two deck tools the clean tail needs
  assert.match(lander(), /^tools:.*deck__deck_post\b.*deck__deck_status\b/m, 'the lander is not granted deck_post and deck_status');
});
