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
import childProcess, { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { attachPaths } from '../media-attach.mjs';
import { runTool } from '../server-tools.mjs';
import { listItems, postItem } from '../store.mjs';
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

/** A PNG at `dir/name`, copied from the real one. */
const aPng = (dir, name) => {
  const at = path.join(dir, name);
  fs.copyFileSync(PNG, at);
  return at;
};
const postedId = (said) => said.content[0].text.match(/itm_[0-9a-f]{12}/)[0];

test('a scratchpad PNG gives one descriptor', async (t) => {
  tempDeck(t);
  const thread = postStored({ kind: 'question', title: 'Does it render?', body: 'Look.' });
  const files = await attachPaths([aPng(aScratchpad(t), 'step-1.png')], { repo: aRepo(t), owner: thread.id, author: 'pilot:pilot-qa' });
  assert.equal(files.length, 1);
  assert.deepEqual({ type: files[0].type, name: files[0].name, bytes: files[0].bytes }, { type: 'image/png', name: 'step-1.png', bytes: fs.statSync(PNG).size });
});

test('the item posted with files carries them, owned by the item', async (t) => {
  tempDeck(t);
  const shot = aPng(aScratchpad(t), 'step-1.png');
  const id = postedId(await runTool('deck_post', { kind: 'question', title: 'Here is the page', body: 'It renders.', files: [shot], author: 'pilot:pilot-qa' }));
  const posted = listItems().find((item) => item.id === id);
  assert.equal(posted.files.length, 1);
  assert.equal(posted.files[0].url.startsWith(`/media/${id}/`), true, 'an item with no ticket owns its own files');
});

test("a poster's own mediaOwner never becomes an item's id (F4)", async (t) => {
  tempDeck(t);
  const victim = postStored({ kind: 'question', title: 'Already here', body: 'Mine.' });
  const owned = await attachPaths([aPng(aScratchpad(t), 'step-1.png')], { repo: aRepo(t), owner: postStored({ kind: 'ticket', title: 'T', body: 'A ticket.' }).id, author: 'pilot' });
  const posted = postItem({ kind: 'question', title: 'Forged', body: 'x', files: owned, mediaOwner: victim.id });
  assert.notEqual(posted.id, victim.id);
  assert.equal(listItems().filter((item) => item.id === victim.id).length, 1);
});

test("a reply attaches a file from its thread's worktree, though no repo is stamped on it", async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const id = postedId(await runTool('deck_post', { kind: 'question', title: 'Here is the page', body: 'It renders.', repo, author: 'pilot:pilot-qa' }));
  // The worktree list is a git call, so main makes none (deck-never-blocks S8).
  const spy = t.mock.method(childProcess, 'execFileSync');
  syncBuiltinESMExports();
  t.after(() => (spy.mock.restore(), syncBuiltinESMExports()));
  await runTool('deck_reply', { id, text: 'and the shot', files: [aPng(repo, 'shot.png')], author: 'pilot:pilot-qa' });
  assert.equal(spy.mock.callCount(), 0, 'no git on main');
  assert.equal(listItems().find((item) => item.id === id).replies.at(-1).files[0].name, 'shot.png');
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

test('a network path is refused before it is touched', async (t) => {
  tempDeck(t);
  // A host that would hang the call if it were stat'd: the refusal comes first, so it answers at once.
  await assert.rejects(attachPaths(['//192.0.2.1/share/a.png'], { repo: aRepo(t), owner: 'itm_000000000001', author: 'pilot' }), refusal(`files[0]: ${OUTSIDE}`));
});

test('a symlink out of a root is refused', async (t) => {
  const dir = tempDeck(t);
  const repo = aRepo(t);
  // The link sits in the worktree, so its own path passes a check that reads the path as given; its target does not.
  const link = path.join(repo, 'home-link');
  fs.symlinkSync(os.homedir(), link, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(attachPaths([link], { repo, owner: 'itm_000000000001', author: 'pilot' }), refusal(`files[0]: ${OUTSIDE}`));
  assert.deepEqual(mediaFiles(dir), []);
});

test('a missing path is refused naming it', async (t) => {
  tempDeck(t);
  const missing = path.join(aScratchpad(t), 'gone.png');
  await assert.rejects(attachPaths([missing], { repo: aRepo(t), owner: 'itm_000000000001', author: 'pilot' }), refusal(`files[0]: ${missing} does not exist.`));
});

test('a secret name is refused by its name', async (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const env = path.join(repo, '.env');
  fs.writeFileSync(env, 'TOKEN=hello\n');
  await assert.rejects(attachPaths([env], { repo, owner: 'itm_000000000001', author: 'pilot' }), refusal('files[0]: .env is a name that may hold a secret, so it was not attached.'));
});

test('a later refused path leaves no earlier file', async (t) => {
  const dir = tempDeck(t);
  const pad = aScratchpad(t);
  const empty = path.join(pad, 'empty.png');
  fs.writeFileSync(empty, '');
  await assert.rejects(attachPaths([aPng(pad, 'ok.png'), empty], { repo: aRepo(t), owner: 'itm_000000000001', author: 'pilot' }), refusal('files[1]: empty.png is empty.'));
  assert.deepEqual(mediaFiles(dir), []);
});

test('a post the store refuses after its files were copied leaves no file', async (t) => {
  const dir = tempDeck(t);
  const shot = aPng(aScratchpad(t), 'step-1.png');
  await assert.rejects(runTool('deck_post', { kind: 'question', title: 'x', body: 'y', screens: ['a'], files: [shot] }), /takes no screens/);
  assert.deepEqual(mediaFiles(dir), []);
});

test('a gate2 whose gate read is refused leaves no copied file and stores nothing', async (t) => {
  const dir = tempDeck(t);
  const pad = aScratchpad(t);
  // Enough of a checkout for the gate's reads to check it; a sha of the wrong shape is then refused before they run git.
  const repo = path.join(pad, 'repo');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  const gate2 = { kind: 'gate2', title: 'Gate 2', body: 'Walk it.', repo, pr: '#250', sha: 'not-a-sha', files: [aPng(pad, 'step-1.png')], author: 'pilot:pilot-qa' };
  await assert.rejects(runTool('deck_post', gate2), /^DeckRefusal: NOT posted: not-a-sha could not be checked against the pilot branch/);
  assert.deepEqual(mediaFiles(dir), []);
  assert.deepEqual(listItems(), []);
});
