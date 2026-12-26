/**
 * ui-design S6: the four checklists under skills/ui-design/checklists/ are linked from the skill, each
 * carries the agreed heading and table, and the implementer and QA both name the skill they load. S9: the pilot and
 * QA carry a Look notes heading, the pilot and the architect a Design notes one naming the notes file. Structural
 * lints only (ADR 0180): a link, a heading, a field; no sentence of a checklist or an agent is pinned.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILL_DIR = path.join(ROOT, 'skills', 'ui-design');
const CHECKLISTS = path.join(SKILL_DIR, 'checklists');

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

// The body of a `## <name>` section: from its heading to the next `## ` heading or the end.
const section = (source, name) => {
  const start = source.search(new RegExp(`^## ${name}\\s*$`, 'm'));
  if (start < 0) return null;
  const rest = source.slice(start).split('\n').slice(1).join('\n');
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
};

// The markdown link targets in a text, without any `#fragment`.
const linkTargets = (text) => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1].split('#')[0]);

const checklistFiles = () =>
  fs.existsSync(CHECKLISTS) ? fs.readdirSync(CHECKLISTS).filter((name) => name.endsWith('.md')).sort() : [];

test('each checklist is linked and exists', () => {
  const files = checklistFiles();
  assert.ok(files.length > 0, 'skills/ui-design/checklists/ holds no checklist');
  const body = section(read(path.join(SKILL_DIR, 'SKILL.md')), 'Checklists');
  // lint: SKILL.md has a `## Checklists` heading
  assert.ok(body !== null, 'skills/ui-design/SKILL.md has no "## Checklists" heading');
  const targets = linkTargets(body);
  // lint: link exists, each link under `## Checklists` resolves to a file
  for (const target of targets) {
    assert.ok(fs.existsSync(path.join(SKILL_DIR, target)), `SKILL.md links ${target}, which does not exist`);
  }
  // lint: link exists, every checklist file is linked from `## Checklists`
  const linked = new Set(targets.map((target) => path.posix.normalize(target)));
  for (const file of files) {
    assert.ok(linked.has(`checklists/${file}`), `checklists/${file} is not linked from SKILL.md's "## Checklists"`);
  }
});

// An agent definition's body, past its frontmatter.

// A `**<name>**` paragraph heading: bold at the start of a line, so a mention mid-sentence does not count.
