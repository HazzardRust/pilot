/**
 * deck-media S3 (spec 4, 15; E13; A5): an agent attaches a file by its path. `attachPaths` copies a file in only when its
 * real path sits under a worktree of the posting repository or a Claude scratchpad, refuses a name that may hold a
 * secret, and refuses all or nothing; `deck_post` and `deck_reply` take `files` through `runTool`. Each test stands up
 * a store of its own (`tempDeck`) and a repository of its own, and removes the scratchpad it made.
 *
 * The PNG is the Rune deck's own icon, a file a real encoder wrote.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { attachPaths } from '../media-attach.mjs';
import { runTool } from '../server-tools.mjs';
import { listItems } from '../store.mjs';
import { postStored, tempDeck } from '../testUtils.mjs';

const PNG = path.join(import.meta.dirname, '..', 'rune', 'assets', 'icon.png');
const OUTSIDE = "only files under this run's worktrees or your scratchpad can be attached.";

/** A repository of the test's own, outside every root but itself, with its own worktree list. */
function aRepo(t) {
  const repo = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-attach-repo-')));
  execFileSync('git', ['init', '-q', repo]);
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  return repo;
}

/** A Claude scratchpad as the harness makes one: `<os tmpdir>/claude/<session>/scratchpad/`. */
function aScratchpad(t) {
  fs.mkdirSync(path.join(os.tmpdir(), 'claude'), { recursive: true });
  const session = fs.mkdtempSync(path.join(os.tmpdir(), 'claude', 'pilot-attach-'));
  const pad = path.join(session, 'scratchpad');
  fs.mkdirSync(pad);
  t.after(() => fs.rmSync(session, { recursive: true, force: true }));
  return pad;
}

const mediaFiles = (dir) => (fs.existsSync(path.join(dir, 'media')) ? fs.readdirSync(path.join(dir, 'media'), { recursive: true }).filter((name) => /\.(png|json|part)$/.test(name)) : []);
const refusal = (said) => (err) => err.message === said;

test('a scratchpad PNG attaches, and the item posted with it carries files', async (t) => {
  tempDeck(t);
  const shot = path.join(aScratchpad(t), 'step-1.png');
  fs.copyFileSync(PNG, shot);
  const thread = postStored({ kind: 'question', title: 'Does it render?', body: 'Look.' });

  const files = await attachPaths([shot], { repo: aRepo(t), owner: thread.id, author: 'pilot:pilot-qa' });
  assert.equal(files.length, 1);
  assert.deepEqual({ type: files[0].type, name: files[0].name, bytes: files[0].bytes }, { type: 'image/png', name: 'step-1.png', bytes: fs.statSync(PNG).size });

  const said = await runTool('deck_post', { kind: 'question', title: 'Here is the page', body: 'It renders.', files: [shot], author: 'pilot:pilot-qa' });
  const id = said.content[0].text.match(/itm_[0-9a-f]{12}/)[0];
  const posted = listItems().find((item) => item.id === id);
  assert.equal(posted.files.length, 1);
  assert.equal(posted.files[0].url.startsWith(`/media/${id}/`), true, 'an item with no ticket owns its own files');

  await runTool('deck_reply', { id, text: 'and again', files: [shot], author: 'pilot:pilot-qa' });
  assert.equal(listItems().find((item) => item.id === id).replies.at(-1).files[0].name, 'step-1.png');
});

test('outside the roots is refused, nothing posted', async (t) => {
  const dir = tempDeck(t);
  const outside = process.platform === 'win32' ? 'C:/Windows/win.ini' : '/etc/hosts';
  const before = listItems().length;
  await assert.rejects(attachPaths([outside], { repo: aRepo(t), owner: 'itm_000000000001', author: 'pilot' }), refusal(`files[0]: ${OUTSIDE}`));
  await assert.rejects(runTool('deck_post', { kind: 'question', title: 'x', body: 'y', files: [outside] }), refusal(`files[0]: ${OUTSIDE}`));
  assert.equal(listItems().length, before, 'the store has no new item');
  assert.deepEqual(mediaFiles(dir), []);
});

test('a symlink out of a root is refused', async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  // The link sits in the worktree, so its own path passes a check that reads the path as given; its target does not.
  const link = path.join(repo, 'home-link');
  fs.symlinkSync(os.homedir(), link, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(attachPaths([link], { repo, owner: 'itm_000000000001', author: 'pilot' }), refusal(`files[0]: ${OUTSIDE}`));
});

test('a missing path and a secret name are refused, and a later refusal leaves no earlier file', async (t) => {
  const dir = tempDeck(t);
  const repo = aRepo(t);
  const pad = aScratchpad(t);
  const missing = path.join(pad, 'gone.png');
  await assert.rejects(attachPaths([missing], { repo, owner: 'itm_000000000001', author: 'pilot' }), refusal(`files[0]: ${missing} does not exist.`));

  const env = path.join(repo, '.env');
  fs.writeFileSync(env, 'TOKEN=hello\n');
  await assert.rejects(attachPaths([env], { repo, owner: 'itm_000000000001', author: 'pilot' }), refusal('files[0]: .env is a name that may hold a secret, so it was not attached.'));

  // All or nothing: the first file copies, the second is empty, and the first is gone again.
  const good = path.join(pad, 'ok.png');
  const empty = path.join(pad, 'empty.png');
  fs.copyFileSync(PNG, good);
  fs.writeFileSync(empty, '');
  await assert.rejects(attachPaths([good, empty], { repo, owner: 'itm_000000000001', author: 'pilot' }), refusal('files[1]: empty.png is empty.'));
  assert.deepEqual(mediaFiles(dir), []);
});
