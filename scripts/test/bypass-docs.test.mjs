/**
 * bypass-discoverable S2 (spec 1, 7): the install's report and the README name `pilot bypass on` and its cost, and
 * `docs/INSTALL.md` starts a run with a command that exists. Lints of what a doc names, not of its sentences.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');

/** The text of `## <heading>` up to the next `## ` heading. */
const section = (text, heading) => {
  const start = text.indexOf(`\n## ${heading}`);
  assert.notEqual(start, -1, `no "## ${heading}" section`);
  const next = text.indexOf('\n## ', start + 1);
  return text.slice(start, next === -1 ? undefined : next);
};

test('INSTALL step 10 and the README name `pilot bypass on`, its cost as deny and ask rules, and that the user types it', () => {
  const places = {
    'docs/INSTALL.md step 10': section(read('docs/INSTALL.md'), '10. Report what happened'),
    'README.md Install': section(read('README.md'), 'Install'),
  };
  for (const [where, text] of Object.entries(places)) {
    assert.match(text, /`pilot bypass on`/, `${where} names the command`);
    assert.match(text, /deny and ask/i, `${where} names what still binds`);
  }
  assert.match(places['docs/INSTALL.md step 10'], /you never/i, 'step 10 tells the installing agent not to type it');
});

// The retired verb is built, not spelled, so the no-pilot-run lint does not scan this file for it.
const RETIRED_VERB = new RegExp(String.raw`\`pilot ${'r' + 'un'}\b`);

test('docs/INSTALL.md starts a run with `pilot start`, never the retired verb', () => {
  assert.deepEqual(
    read('docs/INSTALL.md').split('\n').filter((line) => RETIRED_VERB.test(line)),
    [],
  );
});
