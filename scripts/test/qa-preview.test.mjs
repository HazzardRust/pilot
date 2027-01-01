/** The measured share of QA's own prompt. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// pilot-qa's own share, in tokens. History: ADR 0251; a raise's reason: its commit (git log -L '/own <= /,+1:scripts/test/qa-preview.test.mjs').
test('QA\'s own share of its prompt stays at or under 5746.5 tokens, with the checklists loaded on demand', async (t) => {
  const { measure } = await import('../measure-prompt.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-share-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const rows = await measure({ root: ROOT, home });
  const qa = rows.find((row) => row.agent === 'pilot-qa');
  const own = (qa.definition + qa.skills + qa.tools) / 4;
  // +126 (run-from-deck S2): deck_post's `run` schema, most of it the guidance signed at Gate 1.
  assert.ok(own <= 5746.5,`pilot-qa's own share is ${own} tokens`);
});
