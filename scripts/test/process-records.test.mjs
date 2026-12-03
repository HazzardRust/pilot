// process-records S2: the implementer and QA each carry, beside their stop rule, one paragraph naming
// which pid to use from Git Bash and how to find one by port (spec 1, 2, 3; L2, L3, L4).
// The pin reads names, not sentences: rewording the paragraph keeps it green while the six stay together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const FILES = ['agents/pilot-implementer.md', 'agents/pilot-qa.md'];
const NAMES = ['$!', 'MSYS', 'Start-Process -PassThru', '/api/health', 'Get-NetTCPConnection', 'pilot ps'];

for (const file of FILES) {
  test(`${file} carries the pid paragraph`, () => {
    const paragraphs = read(file).split(/\n\s*\n/);
    const held = paragraphs.find((p) => NAMES.every((name) => p.includes(name)));
    const best = Math.max(...paragraphs.map((p) => NAMES.filter((name) => p.includes(name)).length));
    assert.ok(held, `no one paragraph of ${file} names all of ${NAMES.join(', ')} (best holds ${best})`);
  });

  test(`${file} gives no /proc/ winpid advice`, () => {
    assert.doesNotMatch(read(file), /\/proc\//, `${file} names /proc/`);
  });
}

// process-records S3: QA sends a `qa refs:` line once its scratch deck is up, its addressee writes it with
// deck_status (QA holds no deck_status, A1), and a resumed QA probes the recorded deck before starting one (spec 5, 6).
const holds = (file, names) => {
  const paragraphs = read(file).split(/\n\s*\n/);
  const best = Math.max(...paragraphs.map((p) => names.filter((name) => p.includes(name)).length));
  assert.ok(paragraphs.some((p) => names.every((name) => p.includes(name))),
    `no one paragraph of ${file} names all of ${names.join(', ')} (best holds ${best})`);
};

test('QA sends its refs once the deck is up', () => {
  holds('agents/pilot-qa.md', ['pilot deck --scratch', 'qa refs:', 'branch=', 'worktree=', 'url=', 'pid=', 'dir=', 'command=']);
});

for (const file of ['agents/pilot-co-pilot.md', 'agents/pilot.md']) {
  test(`its addressee writes them: ${file}`, () => holds(file, ['qa refs:', 'deck_status']));
}

test('a resumed QA probes before it starts', () => {
  holds('agents/pilot-qa.md', ['Resumed', '/api/health', '`pid`', '`dir`', '`command`']);
});
