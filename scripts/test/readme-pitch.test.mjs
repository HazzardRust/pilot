/**
 * The README is a pitch (readme-pitch): a tagline and three one-line hooks open it, and the
 * operator detail stays out of it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { helpSubcommands } from './lib/help-subcommands.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');

/** The relative link targets of `text`'s Markdown links, anchors dropped; web, mail and in-page links excluded. */
function links(text) {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((t) => !/^(#|[a-z][a-z0-9+.-]*:)/i.test(t))
    .map((t) => t.split('#')[0]);
}

test('every relative link resolves', () => {
  const targets = links(read('README.md'));
  assert.ok(targets.length > 0, 'the README links into the tree');
  assert.deepEqual(targets.filter((t) => !fs.existsSync(path.join(ROOT, t))), [], 'a link to nothing');
  assert.deepEqual(links('[a](docs/x.md#y) [b](https://e.org) [c](#z) [d](mailto:a@b)'), ['docs/x.md']);
});

// A command is one in code (`pilot x`) or a bash fence line; prose "the pilot plans" is not. A
// `pilot:<agent>` is an agent type, `/pilot:<skill>` a skill.
// lint: every command and agent the README names exists
test('every command and agent named exists', () => {
  const readme = read('README.md');
  const known = new Set(helpSubcommands());
  const bash = [...readme.matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1]).join('\n');
  const commands = [
    ...[...readme.matchAll(/`pilot ([a-z][a-z0-9-]*)/g)].map((m) => m[1]),
    ...[...bash.matchAll(/^pilot ([a-z][a-z0-9-]*)/gm)].map((m) => m[1]),
  ];
  assert.deepEqual([...new Set(commands)].filter((c) => !known.has(c)), [], 'a command `pilot help` does not list');
  const agents = [...readme.matchAll(/(?<![/\w])pilot:([a-z][a-z0-9-]*)/g)].map((m) => m[1]);
  assert.ok(agents.length > 0, 'the README names agents');
  assert.deepEqual([...new Set(agents)].filter((a) => !fs.existsSync(path.join(ROOT, 'agents', `${a}.md`))), [], 'an agent with no file');
});
