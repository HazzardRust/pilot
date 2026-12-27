/**
 * Slice S1 of installed-commit: which commit an installed plugin root was installed from, read
 * from Claude Code's install record, and how it travels to the health answer and the probe
 * (spec 1, 2, 3). Every record here is in a temp config directory, never the user's own.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { isWindows } from '../../hooks/lib/platform.js';
import { probeDeck } from '../probe.mjs';
import { installedCommit } from '../version.mjs';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);

/** A temp config directory; `write(text)` puts `text` in its install record. */
function aConfig(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'plugins'));
  const write = (text) => fs.writeFileSync(path.join(dir, 'plugins', 'installed_plugins.json'), text);
  return { dir, write, root: path.join(dir, 'plugins', 'cache', 'pilot', 'pilot', '0.9.20') };
}

/** A record shaped as Claude Code 2.1.355 writes it, one entry per `[installPath, gitCommitSha]`. */
const recordOf = (...entries) =>
  JSON.stringify({
    version: 2,
    plugins: {
      'pilot@pilot': entries.map(([installPath, gitCommitSha]) => ({
        scope: 'user',
        installPath,
        version: path.basename(installPath),
        installedAt: '2026-11-20T05:00:00.000Z',
        lastUpdated: '2026-12-15T06:10:04.818Z',
        gitCommitSha,
      })),
    },
  });

test("the commit is the record's for this root", (t) => {
  const { dir, write, root } = aConfig(t);
  write(recordOf([path.join(path.dirname(root), '0.9.19'), NEW], [root, OLD]));
  assert.equal(installedCommit(root, dir), OLD);
  assert.equal(installedCommit(root + path.sep, dir), OLD, 'a trailing separator is the same root');
  if (isWindows()) assert.equal(installedCommit(root.toUpperCase(), dir), OLD, 'another case is the same root');
});

test('an unknowable commit is null', (t) => {
  const { dir, write, root } = aConfig(t);
  assert.equal(installedCommit(root, dir), null, 'no record');
  const unknowable = {
    'malformed JSON': '[[[',
    'a record that is null': 'null',
    'no entry for the root': recordOf([path.join(path.dirname(root), '0.9.19'), OLD]),
    'no commit': recordOf([root, undefined]),
    'a short commit': recordOf([root, 'f9829eef']),
    'a commit with a line after it': recordOf([root, `${OLD}\n`]),
    'two entries that disagree': recordOf([root, OLD], [root, NEW]),
    'two entries, one with no commit': recordOf([root, OLD], [root, undefined]),
  };
  for (const [name, text] of Object.entries(unknowable)) {
    write(text);
    assert.equal(installedCommit(root, dir), null, name);
  }
  write(recordOf([root, OLD], [root, OLD]));
  assert.equal(installedCommit(root, dir), OLD, 'two entries that agree are known');
});

test('health keeps the commit the process started with', (t) => {
  const { dir, write } = aConfig(t);
  write(recordOf([REPO, OLD]));
  // A process of its own: the commit is read once, when the module loads.
  const script = `import fs from 'node:fs';
const { healthOf } = await import(${JSON.stringify(pathToFileURL(path.join(REPO, 'deck', 'health.mjs')).href)});
const before = healthOf().commit;
fs.writeFileSync(process.argv[1], process.argv[2]);
console.log(JSON.stringify([before, healthOf().commit]));`;
  const argv = ['--input-type=module', '-e', script, path.join(dir, 'plugins', 'installed_plugins.json'), recordOf([REPO, NEW])];
  const env = { ...process.env, CLAUDE_CONFIG_DIR: dir, PILOT_DECK_DIR: path.join(dir, 'deck') };
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, argv, { env, encoding: 'utf8' })), [OLD, OLD]);
});

test('a commit that is not hex never reaches the terminal', async (t) => {
  let commit;
  const server = http.createServer((request, response) => response.end(JSON.stringify({ ok: true, pid: 7, version: '0.9.20', commit })));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const probe = () => probeDeck(`http://127.0.0.1:${server.address().port}`);

  commit = OLD;
  assert.equal((await probe()).commit, OLD);
  for (commit of [`\u001b]0;owned\u0007${OLD}`, `${OLD.slice(4)}\u001b[2J`, OLD.toUpperCase(), 7, [OLD], null]) {
    const found = await probe();
    assert.equal(found.state, 'deck');
    assert.ok(!('commit' in found), JSON.stringify(commit));
  }
});
