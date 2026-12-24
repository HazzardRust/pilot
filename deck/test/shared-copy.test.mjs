/**
 * deck-in-memory S2: the store hands every reader one tree and every writer a draft over it, so a deck that has
 * started parses nothing more (spec 1, 12). Every store is a temp `PILOT_DECK_DIR`; no test here starts a process.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';

import { SIGN_OFF } from '../items.mjs';
import { startLanding } from '../landing.mjs';
import { WRITING_TOOLS, runTool } from '../server-tools.mjs';
import { announceChange } from '../server-wait.mjs';
import { addReply, archiveOld, archivedItem, clearNotice, listItems, postItem, registerRun, repliesSince, resolveItem, setSlices, storeFile, takeTicket } from '../store.mjs';
import { readDeck, writeDeck } from '../store-core.mjs';
import { writeLander } from '../store-landers.mjs';
import { deckSnapshot, snapshotParses } from '../store-snapshot.mjs';
import { postStored, respelt, shapedTicketBody, tempDeck } from '../testUtils.mjs';
import { TOOLS } from '../tools.mjs';
import { writeTurn } from '../write-line.mjs';

const REPO = path.join('D:', 'work', 'shared-copy');
const ask = (title) => postItem({ kind: 'question', title, body: 'A or B', repo: REPO, author: '' });

/** The deck a fresh read of the files gives, whatever is held: the file's own time moves, so it is parsed again. */
function reparsed() {
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(storeFile(), later, later);
  return deckSnapshot();
}

test('a deck that has started parses nothing more', async (t) => {
  tempDeck(t);
  const thread = ask('Counted');
  const now = new Date().toISOString();
  writeLander(REPO, { pid: 4242, startedAt: now, lastMoveAt: now, moveless: 0 });
  deckSnapshot();
  const before = snapshotParses();

  const wait = runTool('deck_wait', { author: 'pilot:pilot-lander', repo: REPO, since: repliesSince(0, 0).seq, timeout: 300 }, new AbortController().signal);
  for (let read = 0; read < 20; read += 1) assert.equal(listItems().length, deckSnapshot().items.length);
  for (let reply = 0; reply < 5; reply += 1) {
    addReply(thread.id, `reply ${reply}`);
    announceChange('test');
  }
  const readOnly = TOOLS.map(({ name }) => name).filter((name) => !WRITING_TOOLS.has(name));
  for (const name of readOnly) await runTool(name, { repo: REPO, timeout: 1 }, new AbortController().signal);
  await wait;

  assert.deepEqual(readOnly, ['deck_read', 'deck_wait']);
  assert.equal(deckSnapshot().items[0].replies.length, 5, 'and what is read is what was saved');
  assert.equal(snapshotParses() - before, 0);
});

test('the shared copy after a save is what the files read back as', (t) => {
  const dir = fs.realpathSync.native(tempDeck(t));
  const untouched = ask('Untouched');
  const live = postItem({ kind: 'ticket', title: 'Live', body: shapedTicketBody(), repo: REPO });
  takeTicket(live.id);
  registerRun({ repo: respelt(dir), pid: 4242 });
  deckSnapshot();

  const deck = readDeck();
  const find = (id) => deck.items.find((item) => item.id === id);
  Object.assign(find(live.id), { state: 'yellow', live: true, estimate: 5, gone: undefined }); // each drops on a read
  deck.items.push({ ...find(untouched.id), id: 'itm_0000000000c1', repo: respelt(dir), landing: { state: 'running', pid: 7 } });
  const same = deckSnapshot().items.find((item) => item.id === untouched.id);
  writeDeck(deck);
  const kept = deckSnapshot();
  const parses = snapshotParses();

  assert.equal(kept.items.find((item) => item.id === untouched.id), same, 'an untouched thread is the same object');
  assert.deepEqual(kept, reparsed());
  assert.equal(snapshotParses(), parses + 1, 'the comparison was against a parse');
});

test('a save that fails leaves the shared copy as it was', (t) => {
  tempDeck(t);
  const thread = ask('Kept');
  const before = deckSnapshot();
  const rename = mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('disk'), { code: 'EIO' }); });
  try {
    assert.throws(() => addReply(thread.id, 'lost'), /disk/);
  } finally {
    rename.mock.restore();
  }

  assert.deepEqual(deckSnapshot(), before);
  assert.deepEqual(listItems()[0].replies, []);
});

test('a save takes only what readDeck gave', (t) => {
  tempDeck(t);
  ask('Whole');
  for (const other of [deckSnapshot(), { ...readDeck() }, readDeck().items]) assert.throws(() => writeDeck(other), TypeError);
});

test('each write keeps the store it replaced as its backup, with no read between', (t) => {
  tempDeck(t);
  const thread = ask('Backed up');
  addReply(thread.id, 'one');
  const before = fs.readFileSync(storeFile(), 'utf8');
  addReply(thread.id, 'two');

  assert.equal(fs.readFileSync(`${storeFile()}.bak`, 'utf8'), before);
});

test('the archive leaves the shared copy without the threads it moved', (t) => {
  tempDeck(t);
  const old = ask('Old');
  const open = ask('Open');
  resolveItem(old.id, 'Settled: A');
  clearNotice(old.id);
  const parses = snapshotParses();

  const { moved } = archiveOld({ now: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000) });

  assert.deepEqual(moved, [old.id]);
  assert.deepEqual(deckSnapshot().items.map((item) => item.id), [open.id]);
  assert.equal(archivedItem(old.id).resolution, 'Settled: A');
  assert.equal(snapshotParses(), parses);
});

test('a sign-off settles through the shared copy', async (t) => {
  tempDeck(t);
  const made = (name) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `shared-copy-${name}-`));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
  };
  const [repo, worktree] = [made('repo'), made('wt')];
  fs.mkdirSync(path.join(repo, '.git'));
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${repo.replaceAll('\\', '/')}/.git/worktrees/x\n`);
  const { id: ticket } = postStored({ kind: 'ticket', title: 'x', body: shapedTicketBody(), repo, state: 'yellow' });
  setSlices(registerRun({ repo, pid: 4242 }).id, [{ slice: 'x', state: 'in QA' }], undefined, { slug: 'x', ticket, worktree });
  const gate = postStored({ kind: 'gate2', title: 'Gate 2', body: 'Walk it.', repo, ticket, sha: '1a2b3c4', options: [SIGN_OFF] });
  const child = Object.assign(new EventEmitter(), { pid: 9000 });
  for (const name of ['stdout', 'stderr']) child[name] = Object.assign(new EventEmitter(), { setEncoding() {} });
  const logged = t.mock.method(console, 'error', () => {});
  const parses = snapshotParses();

  addReply(gate.id, SIGN_OFF);
  startLanding(gate.id, { spawn: () => child, env: {} });
  const running = deckSnapshot().items.find((item) => item.id === gate.id).landing;
  child.stdout.emit('data', 'landed feat/x on pilot at 1a2b3c4');
  child.emit('close', 0, null);
  await writeTurn();

  const settled = deckSnapshot().items.find((item) => item.id === gate.id);
  assert.equal(running.pid, 9000);
  assert.equal(settled.landing.state, 'landed');
  assert.equal(settled.resolution, 'landed at 1a2b3c4');
  assert.equal(snapshotParses(), parses);
  assert.deepEqual(logged.mock.calls.flatMap(({ arguments: said }) => said).filter((line) => /TypeError|extensible|read only|Cannot/.test(String(line?.stack ?? line))), []);
  assert.deepEqual(deckSnapshot(), reparsed());
});
