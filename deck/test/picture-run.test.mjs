/**
 * "Get screenshots for me" (walkthrough-pictures S1): which page may be opened, who takes the press, and that every way a
 * run ends leaves the walkthrough unsigned with its button back. No `claude` starts here: the helper is a recorder, and the
 * testing agent is a real `deck_wait` parked in this process.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { SIGN_OFF, handsTo, isOpen, messagesOf, ownerOf, threadState } from '../items.mjs';
import { answerPictures, pageOf, startPictures } from '../picture-run.mjs';
import { runTool } from '../server-tools.mjs';
import { PICTURES_MS, picturesOf } from '../pictures-state.mjs';
import { CHANGED_FOR_WAITER, announceChange, armStateTimers, changes } from '../server-wait.mjs';
import { readDeck, writeDeck } from '../store-core.mjs';
import { addReply, currentSeq, listItems, postItem } from '../store.mjs';
import { tempDeck } from '../testUtils.mjs';
import { agentSpawn } from './lib/agent-spawn.mjs';

const hook = createRequire(import.meta.url)('../../hooks/lib/deck.js');

const REPO = 'D:/work/pictures';
const QA = 'pilot:pilot-qa';
const PAGE = 'http://127.0.0.1:4999/orders';
const STEPS = ['Open the page.', 'Press Lamps.', 'Open it in Word.', 'Press Teapots.'];
const PNG = fs.readFileSync(path.join(import.meta.dirname, '..', 'rune', 'assets', 'icon.png'));

const stored = (id) => listItems().find((item) => item.id === id);
const walkthrough = (over = {}) => postItem({ kind: 'walkthrough', title: 'Orders', body: 'The made-up orders at `127.0.0.1:4999`, a test page.', repo: REPO, author: QA, url: PAGE, screens: STEPS, ...over });
const linesOn = (id) => messagesOf(stored(id)).map((message) => message.text);
const save = (folder, ...numbers) => { for (const n of numbers) fs.writeFileSync(path.join(folder, `step-${n}.png`), PNG); };

/** A wait of `kind`'s own, parked until the test ends; `heard` holds what it was handed. */
function park(t, author, item) {
  const hangup = new AbortController();
  t.after(() => hangup.abort());
  const wait = { heard: null };
  wait.done = runTool('deck_wait', { ...(author && { author }), repo: REPO, item, since: currentSeq(), timeout: 60_000 }, hangup.signal)
    .then((said) => (wait.heard = JSON.parse(said.content[0].text).replies));
  return wait;
}

/** The home of the last `aDeck`, for `over`. */
let home;

/** A deck of the test's own, and the deps a helper starts on: a temp home, an absolute `claude`, a recorder. */
function aDeck(t, over = {}) {
  tempDeck(t);
  const own = home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-pictures-home-'));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
  const { spawn, calls } = agentSpawn();
  const stopped = [];
  return { calls, stopped, deps: { spawn, env: { PATH: 'C:\\bin' }, claude: path.join(home, 'claude.exe'), home, stop: async (pid) => stopped.push(pid), ...over } };
}

/** The helper's last words in the file its output goes to, then its exit. */
function ends({ options, exit }, said = '', { code = 0, ...more } = {}) {
  fs.writeSync(options.stdio[1], JSON.stringify({ type: 'result', result: said, ...more }));
  exit(code);
}

/** Waits for the run on `id` to be over: the button back and its folder gone, a helper's or the testing agent's. */
async function over(id) {
  const folders = [path.join(home, '.claude', 'pilot', 'pictures', id), stored(id).pictures?.folder ?? ''];
  const isOver = () => stored(id).pictures?.startedAt === undefined && !folders.some((folder) => fs.existsSync(folder));
  // The deck tells its waits last, once it has let the run go; a folder already gone may be a moment before that.
  let told = false;
  const look = () => (told ||= isOver());
  changes.on(CHANGED_FOR_WAITER, look);
  try {
    for (let tries = 0; tries < 400 && !told; tries += 1) {
      await sleep(10);
      if (tries >= 20) look(); // it was over before this began
    }
  } finally {
    changes.off(CHANGED_FOR_WAITER, look);
  }
  assert.ok(told, `the run on ${id} never ended`);
}

test("the user's own deck is never opened", () => {
  for (const port of [4321, 5555]) {
    for (const host of ['127.0.0.1', 'localhost', 'LOCALHOST', '2130706433', '0x7f.1', '[::1]', '127.0.0.2', 'someone@127.0.0.1', 'localhost.']) {
      const { origin, why } = pageOf({ url: `http://${host}:${port}/t/itm_1` }, [4321, 5555]);
      assert.equal(origin, undefined, `${host}:${port}`);
      assert.match(why, /^No screenshots: /, `${host}:${port}`);
    }
  }
  assert.match(pageOf({ url: 'http://0x7f.1:4321' }, [4321]).why, /your own deck/, 'judged once parsed');
  assert.deepEqual(pageOf({ url: 'http://127.0.0.1:4999/t/itm_1' }, [4321, 5555]), { origin: 'http://127.0.0.1:4999' }, "a scratch deck's port");
});

test('only a page on this computer', () => {
  for (const url of [undefined, '', 'file:///C:/work/page.html', 'C:\\work\\pages', 'https://github.com/someone/repo', 'http://127.0.0.1.example.com:4999/', 'http://']) {
    const page = pageOf({ url }, [4321]);
    assert.equal(page.origin, undefined, String(url));
    assert.match(page.why, /no page on this computer/, String(url));
  }
  const worded = pageOf({ url: 'http://localhost:4999/a?b=c --proxy-server=evil, then http://127.0.0.1:4321' }, [4321]);
  assert.deepEqual(worded, { origin: 'http://localhost:4999' }, 'the origin alone, of the first address');
});

test('the start has a browser and nothing else', (t) => {
  const { calls, deps } = aDeck(t);
  const { id } = walkthrough({ url: `${PAGE}?step=secretword`, body: 'Bodyword at `127.0.0.1:4999`, a test page.', screens: ['Press Stepword.'] });

  assert.deepEqual(startPictures(id, deps), { by: 'helper' });
  const [{ args, options, brief }] = calls;
  const after = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(after('--tools'), '', 'no built-in tool');
  assert.ok(args.includes('--restricted') && args.includes('--strict-mcp-config'));
  assert.equal(after('--permission-mode'), 'dontAsk');
  const allowed = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--permission-mode'));
  assert.deepEqual(allowed, ['navigate_page', 'click', 'fill', 'type_text', 'press_key', 'hover', 'wait_for', 'take_snapshot', 'take_screenshot', 'list_pages'].map((tool) => `mcp__pictures__${tool}`));
  assert.doesNotMatch(args.join(' '), /Stepword|Bodyword|secretword|orders/i, 'nothing the walkthrough says is on the command line');
  assert.match(brief, /1\. Press Stepword\.[\s\S]*Bodyword/, 'it is on stdin');
  assert.doesNotMatch(brief, /For the testing agent/);

  const { mcpServers } = JSON.parse(fs.readFileSync(after('--mcp-config'), 'utf8'));
  assert.deepEqual(Object.keys(mcpServers), ['pictures'], 'one server');
  const { args: flags, env } = mcpServers.pictures;
  assert.deepEqual(flags.splice(0, 2), ['--prefix', options.cwd], 'npm looks in no folder above the run');
  assert.match(flags[1], /^chrome-devtools-mcp@\d+\.\d+\.\d+$/, 'pinned');
  // Each of these holds the one origin (L2): without the three Chrome flags, a new tab or a page's WebRTC goes past the tool's own limit.
  assert.deepEqual(flags.slice(2), [
    '--isolated', '--headless', '--no-usage-statistics', '--no-performance-crux', '--no-javascript-evaluation',
    '--allowedUrlPattern', 'http://127.0.0.1:4999/*',
    '--chromeArg=--proxy-server=http://127.0.0.1:1',
    '--chromeArg=--proxy-bypass-list=<-loopback>;127.0.0.1:4999',
    '--chromeArg=--webrtc-ip-handling-policy=disable_non_proxied_udp',
  ]);
  assert.deepEqual([env.TEMP, env.TMP, env.TMPDIR], Array(3).fill(options.cwd), "its files stay in the run's folder");
  calls[0].exit(1);
  return over(id);
});

/** That no other account can read or write `folder`; Windows keeps that in the profile's own rights, not in a mode. */
const isPrivate = (folder) => process.platform === 'win32' || (fs.statSync(folder).mode & 0o077) === 0;

test("no other account can reach a run's folder", async (t) => {
  const { calls, deps } = aDeck(t);
  const { id } = walkthrough();
  startPictures(id, deps);
  const { cwd } = calls[0].options;
  // `npx` runs what it finds in every folder above, and this deck's store is in the shared temp folder, as a scratch deck's is.
  assert.equal(path.relative(deps.home, cwd), path.join('.claude', 'pilot', 'pictures', id));
  assert.ok(path.relative(process.env.PILOT_DECK_DIR, cwd).startsWith('..'), 'not under the store');
  for (const folder of [cwd, path.dirname(cwd)]) assert.ok(isPrivate(folder), folder);
  calls[0].exit(1);
  await over(id);

  const folders = [];
  for (const { id: asked } of [walkthrough(), walkthrough()]) {
    park(t, QA, asked);
    startPictures(asked, deps);
    const { folder } = stored(asked).pictures;
    assert.ok(linesOn(asked)[0].includes(`Folder: ${folder}.`));
    assert.match(path.relative(os.tmpdir(), folder), /^pilot-pictures-\w{6}$/, 'a name nobody can take first');
    assert.ok(isPrivate(folder), folder);
    folders.push(folder);
    answerPictures(asked, 'Screenshots:\n1 yours: done', QA);
    await over(asked);
  }
  assert.notEqual(folders[0], folders[1]);
});

test('a store somebody else exported aims no folder of a run', (t) => {
  const { calls, deps } = aDeck(t);
  const precious = path.join(process.env.PILOT_DECK_DIR, 'precious');
  fs.mkdirSync(precious);
  const { id } = walkthrough();
  const change = (from, fields) => {
    const deck = readDeck();
    Object.assign(deck.items.find((item) => item.id === from), fields);
    writeDeck(deck);
  };
  change(id, { pictures: { startedAt: new Date().toISOString(), by: 'qa', folder: precious } });
  assert.throws(() => answerPictures(id, 'Screenshots:\n1 picture', QA), { name: 'DeckRefusal' });
  change(id, { id: '..', pictures: { startedAt: '2026-01-01T00:00:00.000Z', by: 'qa', folder: precious } });
  assert.equal(startPictures('..', deps).by, null);
  assert.match(linesOn('..').join(), /could not start: its thread has an id this deck did not make/);
  assert.equal(calls.length, 0);
  assert.ok(fs.existsSync(precious), 'nothing is removed');
});

test("a testing agent's answer after the deck restarted is read from its own folder", async (t) => {
  aDeck(t);
  const { id } = walkthrough();
  // What the store holds of a press the last deck took; this process never heard of the run.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-pictures-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const deck = readDeck();
  deck.items.find((item) => item.id === id).pictures = { startedAt: new Date(Date.now() - 60_000).toISOString(), by: 'qa', folder };
  writeDeck(deck);
  save(folder, 1);

  assert.match(answerPictures(id, 'Screenshots:\n1 picture\n2 yours: a\n3 yours: b\n4 yours: c', QA), /Nothing more is owed/);
  await over(id);
  const [first, left] = messagesOf(stored(id));
  assert.deepEqual([first.text, first.files.length], ['Step 1: Open the page.', 1]);
  assert.match(left.text, /^Left to you:/);
});

test('one press, one agent', async (t) => {
  const { calls, deps } = aDeck(t);
  const asked = walkthrough();
  const other = walkthrough();
  const mine = park(t, QA, asked.id);
  const elsewhere = park(t, QA, other.id);
  const pilots = park(t, undefined, asked.id);

  assert.deepEqual(startPictures(asked.id, deps), { by: 'qa' });
  await mine.done;
  assert.deepEqual(mine.heard.map(({ event, to, itemId }) => [event, to, itemId]), [['screenshots-asked', 'qa', asked.id]]);
  assert.match(mine.heard[0].text, /Page: http:\/\/127\.0\.0\.1:4999\. Folder: .+pilot-pictures-\w{6}\. Answer before \d{4}-/);
  await sleep(20);
  assert.deepEqual([elsewhere.heard, pilots.heard, calls.length], [null, null, 0], 'no other wait has it, and no helper started');

  const free = walkthrough();
  assert.deepEqual(startPictures(free.id, deps), { by: 'helper' }, 'a wait on another thread takes nothing');
  assert.deepEqual(linesOn(free.id), []);
  park(t, undefined, free.id);
  calls[0].exit(1);
  await over(free.id);
  assert.deepEqual(startPictures(free.id, deps), { by: 'helper' }, "nor does a pilot's wait");
  calls[1].exit(1);
  await over(free.id);
  answerPictures(asked.id, 'Screenshots:\n1 yours: done', QA);
  await over(asked.id);
});

test('a wait that ends as the press comes leaves no line behind', async (t) => {
  const { calls, deps } = aDeck(t);
  const { id } = walkthrough();
  // Its cursor is past everything to come, so it is parked and takes nothing: what a wait ending in the same moment looks like.
  const hangup = new AbortController();
  t.after(() => hangup.abort());
  runTool('deck_wait', { author: QA, repo: REPO, item: id, since: currentSeq() + 1000, timeout: 60_000 }, hangup.signal);

  assert.deepEqual(startPictures(id, deps), { by: 'helper' });
  assert.deepEqual(linesOn(id), []);
  assert.equal(calls.length, 1);
  calls[0].exit(1);
  await over(id);
});

test('a silent agent does not block the button', async (t) => {
  const { calls, deps } = aDeck(t, { limitMs: 20 });
  const { id } = walkthrough();
  park(t, QA, id);
  assert.equal(startPictures(id, deps).by, 'qa');
  await over(id);

  const said = linesOn(id).filter((text) => !text.startsWith('Screenshots asked for'));
  assert.deepEqual(said, ['The testing agent gave no screenshots in 10 minutes. The next press starts a helper instead.']);
  assert.equal(picturesOf(stored(id)).state, 'ready');
  assert.throws(() => answerPictures(id, 'Screenshots:\n1 picture', QA), { name: 'DeckRefusal' }, 'a late answer');
  park(t, QA, id);
  assert.equal(startPictures(id, { ...deps, limitMs: undefined }).by, 'helper', 'though a wait is parked');
  assert.throws(() => answerPictures(id, 'Screenshots:\n1 picture', QA), { name: 'DeckRefusal' }, "beside a helper's");
  calls[0].exit(0);
  await over(id);

  const signed = walkthrough();
  assert.throws(() => answerPictures(signed.id, 'Screenshots:\n1 picture', QA), { name: 'DeckRefusal' }, 'nobody asked');
  park(t, QA, signed.id);
  startPictures(signed.id, { ...deps, limitMs: undefined });
  const { folder } = stored(signed.id).pictures;
  t.after(() => fs.rmSync(folder, { recursive: true, force: true })); // its own end is 10 minutes away
  addReply(signed.id, SIGN_OFF);
  assert.throws(() => answerPictures(signed.id, 'Screenshots:\n1 picture', QA), { name: 'DeckRefusal' }, 'after a Sign off');
  assert.equal(answerPictures(signed.id, 'All fixed.', QA), null, 'another reply is not one');
  assert.equal(answerPictures(signed.id, 'Screenshots: here', undefined), null, "nor is the pilot's");
});

test('the line holds nobody else', async (t) => {
  const { deps } = aDeck(t);
  const { id } = walkthrough();
  const before = currentSeq();
  park(t, QA, id);
  startPictures(id, deps);
  const line = messagesOf(stored(id)).at(-1);
  assert.deepEqual([handsTo(line, 'qa'), handsTo(line, 'pilot')], [true, false]);

  // A line stored today carries no `to`: the pilot's alone, and a taken default anybody's who owns it.
  const old = { from: 'deck', event: 'idle', text: 'Idle 20m' };
  assert.deepEqual([handsTo(old, 'pilot'), handsTo(old, 'qa'), handsTo({ ...old, default: true }, 'qa'), handsTo({ from: 'user' }, 'qa')], [true, false, true, true]);

  // What the pilot's two hooks read: the inbox's own 1 ms wait, and the threads the Stop hook holds on.
  const inbox = JSON.parse((await runTool('deck_wait', { since: before, timeout: 1, repo: REPO })).content[0].text);
  assert.deepEqual(inbox.replies, []);
  const asPilots = (item) => hook.unanswered([{ ...item, owner: 'pilot' }], [], 0, REPO).length;
  assert.equal(asPilots(stored(id)), 0);
  const waiting = stored(id);
  assert.equal(asPilots({ ...waiting, replies: [{ from: 'user', text: 'Why?', seq: 1 }, ...waiting.replies] }), 1, "and it hides no reply of the user's");
  answerPictures(id, 'Screenshots:\n1 yours: done', QA);
  await over(id);
});

test('two presses, one helper', async (t) => {
  const { calls, deps } = aDeck(t);
  const [first, second, third, waited] = [walkthrough(), walkthrough(), walkthrough(), walkthrough()];
  assert.equal(startPictures(first.id, deps).by, 'helper');
  assert.equal(startPictures(first.id, deps).by, null);
  assert.equal(calls.length, 1);
  assert.deepEqual(linesOn(first.id), []);

  park(t, QA, waited.id);
  assert.equal(startPictures(waited.id, deps).by, 'qa');
  assert.equal(startPictures(waited.id, deps).by, null);
  assert.equal(linesOn(waited.id).length, 1);

  assert.equal(startPictures(second.id, deps).by, 'helper', 'a testing agent at work is no helper');
  assert.equal(startPictures(third.id, deps).by, null);
  assert.equal(calls.length, 2);
  assert.match(linesOn(third.id).join(), /two helpers are already running/);
  assert.equal(picturesOf(stored(third.id)).state, 'ready');

  for (const call of calls) call.exit(1);
  answerPictures(waited.id, 'Screenshots:\n1 yours: done', QA);
  for (const { id } of [first, second, waited]) await over(id);
  assert.equal(startPictures(third.id, deps).by, 'helper', 'and there is room again');
  calls[2].exit(1);
  await over(third.id);
});

for (const by of ['helper', 'qa']) {
  test(`pictures sign nothing, from ${by}`, async (t) => {
    const { calls, deps } = aDeck(t);
    const { id } = walkthrough();
    addReply(id, 'Is step 3 needed?');
    const facts = () => {
      const item = stored(id);
      return { open: isOpen(item), owner: ownerOf(item), state: threadState(item), users: messagesOf(item).filter((message) => message.from === 'user') };
    };
    const before = facts();
    assert.equal(before.users[0].deliveredAt, undefined, 'unread');
    if (by === 'qa') park(t, QA, id);

    assert.equal(startPictures(id, deps).by, by);
    save(by === 'qa' ? stored(id).pictures.folder : calls[0].options.cwd, 1, 2);
    const last = '1 picture\n2 picture\n3 yours: it needs Word\n4 yours: it deletes an order';
    if (by === 'qa') await runTool('deck_reply', { id, author: QA, text: `Screenshots:\n${last}` });
    else ends(calls[0], last);
    await over(id);

    assert.deepEqual(facts(), before);
    const posted = messagesOf(stored(id)).filter((message) => message.event === 'screenshots');
    assert.deepEqual(posted.map(({ text, files }) => [text, files?.map((file) => file.name)]), [
      ['Step 1: Open the page.', ['step-1.png']],
      ['Step 2: Press Lamps.', ['step-2.png']],
      ['Left to you:\n\n- Step 3: it needs Word\n- Step 4: it deletes an order', undefined],
    ]);
  });
}

test('only step pictures are taken', async (t) => {
  const { calls, deps } = aDeck(t);
  const { id } = walkthrough({ screens: [...STEPS, 'Press Kettles.'] });
  startPictures(id, deps);
  const { cwd } = calls[0].options;
  save(cwd, 1, 2, 9);
  fs.writeFileSync(path.join(cwd, 'other.png'), PNG);
  fs.writeFileSync(path.join(cwd, 'step-3.png'), 'a text file');
  const outside = path.join(process.env.PILOT_DECK_DIR, 'outside.png');
  fs.writeFileSync(outside, PNG);
  let linked = true;
  try {
    fs.symlinkSync(outside, path.join(cwd, 'step-4.png'));
  } catch {
    linked = false; // Windows without the right to make one
  }
  ends(calls[0], `Done.\n1 picture\n2 yours: the password is password=hunter2abc9\n3 picture\n5 yours: ${'long '.repeat(80)}\n9 picture`);
  await over(id);

  const files = messagesOf(stored(id)).flatMap((message) => message.files ?? []).map((file) => file.name);
  assert.deepEqual(files, ['step-1.png'], `a step said to be left has none${linked ? ', nor has a link' : ''}`);
  const left = linesOn(id).at(-1).split('\n').slice(2);
  assert.match(left[0], /^- Step 2: its reason looked like it held a password/);
  assert.equal(left[1], '- Step 3: a picture was promised and none came');
  assert.equal(left[2], '- Step 4: no picture and no reason was given');
  assert.ok(left[3].startsWith('- Step 5: long long') && left[3].length <= 210, left[3]);
  assert.doesNotMatch(linesOn(id).join('\n'), /hunter2/);
});

test('every ending says so once', async (t) => {
  const { calls, stopped, deps } = aDeck(t);
  /** Presses on a new walkthrough, lets `act` end the run, and gives back what is on the thread, its button checked. */
  const endedBy = async (act, more = {}, item = {}) => {
    const { id } = walkthrough(item);
    startPictures(id, { ...deps, ...more });
    await act?.(calls.at(-1), id);
    await over(id);
    assert.equal(picturesOf(stored(id))?.state ?? 'none', stored(id).replies.some((each) => each.text === SIGN_OFF) ? 'none' : 'ready');
    return linesOn(id);
  };

  assert.deepEqual(await endedBy(null, { env: { PILOT_DECK_NO_START: '1' } }), ['No screenshots: the helper could not start: starting an agent is turned off on this deck.']);
  assert.deepEqual(await endedBy(null, { claude: 'claude' }), ['No screenshots: the helper could not start: claude was not found on the PATH.']);
  assert.deepEqual(await endedBy((call) => call.fail(new Error('EPERM'))), ['No screenshots: the helper could not start.']);
  assert.deepEqual(await endedBy(null, {}, { screens: undefined }), ['No screenshots: this walkthrough lists no steps.']);
  assert.deepEqual(await endedBy(null, {}, { url: 'http://127.0.0.1:4321/', body: 'The deck at `127.0.0.1:4321`, a real one.' }), ['No screenshots: its page is your own deck, which is never opened for this.']);

  assert.deepEqual(
    await endedBy((call) => { save(call.options.cwd, 1); call.exit(1); }),
    ['Step 1: Open the page.', 'The helper stopped with an error before it was done. Press again to try once more.'],
    'with the picture it had',
  );
  assert.deepEqual(
    await endedBy((call) => save(call.options.cwd, 1), { limitMs: 20 }),
    ['Step 1: Open the page.', 'The helper was stopped after 10 minutes. Press again to try once more.'],
  );
  assert.equal(stopped.length, 1);
  const spoke = await endedBy(null, { limitMs: 20, stop: async () => ends(calls.at(-1), '3 yours: it needs Word', { code: 1 }) });
  assert.match(spoke.join(), /was stopped after 10 minutes[\s\S]*- Step 3: it needs Word/, 'what it said as it was stopped is kept');
  const unstopped = await endedBy(null, { limitMs: 20, stop: async () => { throw new Error('denied'); } });
  assert.match(unstopped.join(), /could not be stopped, so it may still be running/);

  const signed = await endedBy(async (call, id) => {
    save(call.options.cwd, 1);
    addReply(id, SIGN_OFF);
    announceChange('test');
  });
  assert.deepEqual(signed, [SIGN_OFF], 'nothing after a Sign off');
  assert.equal(stopped.length, 2, 'and its helper is ended');

  const limited = await endedBy((call) => ends(call, 'limit', { code: 1, is_error: true, api_error_status: 429, api_error: 'usage_limit_reached' }));
  assert.match(limited.join(), /^The usage limit was reached\. The next try is possible at \d\d:\d\d\. Press again then\.$/);
  assert.match((await endedBy(null)).join(), /^No screenshots\. The usage limit was reached\. The next try is possible/, 'and the next press starts nothing');
});

test('a press the deck restarted under reads unfinished, and can be pressed again', async (t) => {
  const { calls, deps } = aDeck(t);
  const { id } = walkthrough();
  const deck = readDeck();
  const startedAt = new Date(Date.now() - 9 * 60_000).toISOString();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-pictures-'));
  deck.items.find((item) => item.id === id).pictures = { startedAt, by: 'qa', folder };
  writeDeck(deck);
  assert.deepEqual(picturesOf(stored(id)), { state: 'taking', since: startedAt });
  assert.equal(startPictures(id, deps).by, null);

  const later = Date.now() + 2 * 60_000;
  assert.equal(picturesOf(stored(id), later).state, 'unfinished');
  assert.equal(startPictures(id, { ...deps, now: () => later }).by, 'helper');
  assert.equal(fs.existsSync(folder), false, "and the last press's folder is gone");
  calls[0].exit(1);
  await over(id);
});

test('after a restart the open pages are told when the time is up', async (t) => {
  tempDeck(t);
  const { id } = walkthrough();
  const item = { ...stored(id), pictures: { startedAt: new Date(Date.now() - PICTURES_MS - 950).toISOString(), by: 'helper' } };
  // The deck's timer is unref'd, and so is `AbortSignal.timeout`'s: on Node 22 the run ends under the await.
  const late = new AbortController();
  const limit = setTimeout(() => late.abort(), 5_000);
  t.after(() => clearTimeout(limit));
  const told = once(changes, CHANGED_FOR_WAITER, { signal: late.signal });
  armStateTimers([item], []);
  await told;
  assert.equal(picturesOf(item).state, 'unfinished');
});

test('only an open walkthrough has the button', (t) => {
  tempDeck(t);
  assert.equal(picturesOf(postItem({ kind: 'question', title: 'Which?', body: 'A or B', repo: REPO, author: '' })), null);
  const { id } = walkthrough();
  assert.deepEqual(picturesOf(stored(id)), { state: 'ready' });
  addReply(id, SIGN_OFF);
  assert.equal(picturesOf(stored(id)), null);
});
