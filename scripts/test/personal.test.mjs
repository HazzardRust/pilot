// private-run-files S6, spec 5: a user folder, a temp folder or a real address in what a push or a PR carries is
// named by its place, never by its text. Every name and address here is made up, and each is built from parts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { hostFor } from '../../deck/host.mjs';
import { scanRange } from '../personal.mjs';

const NAME = 'marwick';
const at = (user, domain) => [user, domain].join('@');
const ADDRESS = at('t.marwick', 'quillfen-post.net');
const FOLDER = ['C:', 'Users', NAME].join('\\');
const TEMP = [FOLDER, 'AppData', 'Local', 'Temp', 'run-1'].join('\\');
/** The three kinds of personal text, by the name a refusal gives each. */
const KINDS = [['user folder', `${FOLDER}\\notes`], ['temp folder', TEMP], ['email address', ADDRESS]];

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

/** A temp repository with one commit, its committer an example address; answers its folder and a committer. */
function makeRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'T');
  git(dir, 'config', 'user.email', 't@example.com');
  const commit = (files, message) => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
      git(dir, 'add', '--', name);
    }
    git(dir, 'commit', '-q', '--allow-empty', '-m', message);
    return git(dir, 'rev-parse', 'HEAD');
  };
  return { dir, commit, base: commit({ 'README.md': 'one\ntwo\n' }, 'start') };
}

for (const [what, text] of KINDS) {
  test(`nine refusals: a ${what} in a file`, (t) => {
    const { dir, commit, base } = makeRepo(t);
    commit({ 'docs/a note.md': `first\nsee ${text} now\n` }, 'add a note');
    assert.deepEqual(scanRange(dir, base, 'HEAD'), [{ file: 'docs/a note.md', line: 2, what }]);
  });

  test(`nine refusals: a ${what} in a commit message`, (t) => {
    const { dir, commit, base } = makeRepo(t);
    const sha = commit({}, `subject\n\nseen in ${text}`);
    assert.deepEqual(scanRange(dir, base, 'HEAD'), [{ commit: sha, line: 3, what }]);
  });

  test(`nine refusals: a ${what} in a PR`, (t) => {
    const { dir } = makeRepo(t);
    const host = hostFor(dir, { run: () => assert.fail('nothing is sent') });
    const refused = (send, place) => assert.throws(send, (err) => {
      assert.ok(err.message.includes(`${place} ${what}`), err.message);
      assert.ok(!err.message.includes(NAME), 'the text itself is not repeated');
      return true;
    });
    const body = `fine\n${text}`;
    refused(() => host.open({ base: 'main', head: 'feat/x', title: 'T', body }), 'body:2');
    refused(() => host.open({ base: 'main', head: 'feat/x', title: text, body: 'fine' }), 'title:1');
    refused(() => host.edit(7, { body }), 'body:2');
    refused(() => host.comment(7, body), 'comment:2');
    refused(() => host.upsertComment(7, '<!-- m -->', body), 'comment:2');
  });
}
