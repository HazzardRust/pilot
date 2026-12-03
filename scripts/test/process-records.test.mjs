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
