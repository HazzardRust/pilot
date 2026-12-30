/**
 * Standard steps (standard-steps S1): a named step is stored as its one wording wherever an agent posts it, a bad one
 * or a free-worded listed one is refused with the reason, and a wording the user corrects outlives an update.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Readable } from 'node:stream';

import { secretFile } from '../../hooks/lib/deck-secret.js';
import { listedSteps, recentSteps, setStep, wordSteps } from '../standard-steps.mjs';
import { steps as stepsCommand } from '../steps-command.mjs';
import { runTool } from '../server-tools.mjs';
import { gateHolds } from '../gate-holds.mjs';
import { isOpen, noticesOf } from '../items.mjs';
import { listItems, recordsFor, registerRun } from '../store.mjs';
import { deckOnAPort, postStored, storedDeck, tempDeck } from '../testUtils.mjs';

const FILE = 'C:/x/deck-open.html';
const WORDED = 'Press the Windows key and R, paste `C:/x/deck-open.html` and press Enter → your browser opens the test deck, signed in';
const named = (step, parts = {}) => JSON.stringify({ step, ...parts });
const TEST_DECK = named('open the test deck', { file: FILE });
const REPO = 'C:/work/alpha';

/** The four places an agent hands the user a step, each as `[place, wordSteps' arguments, the text it answers]`. */
const PLACES = [
  ['a walkthrough step', (text) => ['deck_post', { kind: 'walkthrough', screens: ['Look → fine', text] }], (args) => args.screens[1]],
  ['the login line', (text) => ['deck_post', { kind: 'walkthrough', login: text }], (args) => args.login],
  ['a batch in a reply', (text) => ['deck_reply', { id: 'itm_1', text: `1. **Step 1 of 3: open it.** ${text}` }], (args) => args.text.slice(29)],
  ['a human step', (text) => ['deck_status', { slug: 'a', step: text }], (args) => args.step],
];

for (const [place, asked, answered] of PLACES) {
  test(`${place}: a named step is written out, and a bad or free-worded one refused`, (t) => {
    tempDeck(t);
    assert.equal(answered(wordSteps(...asked(TEST_DECK))), WORDED);
    assert.throws(() => wordSteps(...asked(named('open the tst deck', { file: FILE }))), /no standard step is called "open the tst deck"/);
    assert.throws(() => wordSteps(...asked(named('open the test deck'))), /"open the test deck" is missing its part "file"/);
    assert.throws(() => wordSteps(...asked(`Open ${FILE} in your browser`)), /the standard step "open the test deck" freely/);
    assert.equal(answered(wordSteps(...asked(WORDED))), WORDED, 'a line copied from a written step passes');
  });
}

test('a line that words the step both ways is still refused', (t) => {
  tempDeck(t);
  assert.throws(() => wordSteps('deck_post', { login: `${WORDED}, or double-click ${FILE}` }), /open the test deck/);
});

test('a copied line passes when the wording ends in a part whose value holds the fixed part', (t) => {
  tempDeck(t);
  setStep({ name: 'play a file', fixed: 'intro-video' });
  const { login } = wordSteps('deck_post', { login: named('play a file', { file: 'C:/x/intro-video.mp4', result: 'the intro-video plays' }) });
  assert.equal(wordSteps('deck_post', { login }).login, login);
});

test('a reply that is no batch, and a fenced example, are left as they are', (t) => {
  tempDeck(t);
  for (const text of [`The page is ${FILE}.`, `Step 1 of 2: read this\n\`\`\`json\n${named('no such step')}\n\`\`\``]) {
    assert.equal(wordSteps('deck_reply', { id: 'itm_1', text }).text, text);
  }
});

test('a part is one line with no backtick, and only a part the step has', (t) => {
  tempDeck(t);
  const step = (parts) => () => wordSteps('deck_status', { step: named('open the test deck', parts) });
  for (const file of ['C:/x\ny', 'C:/`x`', 'C:\temp', 'a\u2028b']) assert.throws(step({ file }), /the part "file" .* one line with no backtick/);
  assert.throws(step({ file: 3 }), /missing its part "file"/);
  assert.throws(step({ file: FILE, browser: 'Edge' }), /has no part "browser"; its parts are file/);
});

test('a named step that is not readable JSON is refused with the right form', (t) => {
  tempDeck(t);
  for (const step of ['{"step":"open the test deck"', '{"step":"open the test deck","file":"C:\\Users\\x"}']) {
    assert.throws(() => wordSteps('deck_status', { step }), /not readable JSON; write it \{"step":"<name>","<part>":"<value>"\}/);
  }
});

test('parts are filled in one pass, so a value is never read as a part', (t) => {
  tempDeck(t);
  const { step } = wordSteps('deck_status', { step: named('run a command', { shell: 'PowerShell', folder: 'C:/{command}', command: 'echo $& {result} }', result: '$1 prints' }) });
  assert.equal(step, 'In PowerShell, in `C:/{command}`, run `echo $& {result} }` → $1 prints');
});

test('the deck stores a named step written out, and nothing of a refused one', async (t) => {
  tempDeck(t);
  const post = (login) => runTool('deck_post', { kind: 'walkthrough', title: 'Look', body: 'Look at it.', url: 'http://127.0.0.1:1', login, screens: ['Look → fine'], repo: REPO });
  await assert.rejects(post(named('open the test deck')), /missing its part/);
  assert.equal(listItems().length, 0);
  await post(TEST_DECK);
  assert.deepEqual(listItems().map((item) => item.login), [WORDED]);
});

test('a written-out human step over 300 characters meets the record\'s own bound', async (t) => {
  tempDeck(t);
  const run = registerRun({ repo: REPO, pid: process.pid });
  const step = named('open the test deck', { file: `C:/${'x'.repeat(250)}/deck-open.html` });
  await assert.rejects(runTool('deck_status', { run: run.id, slug: 'alpha', slices: [{ slice: 'S1', state: 'planned' }], step }), /one line of 1 to 300 characters/);
  assert.deepEqual(recordsFor(REPO), []);
});

test('a store from before the list has the shipped five', (t) => {
  tempDeck(t);
  assert.deepEqual(listedSteps().map((step) => step.name), ['open the test deck', 'sign in to an app', 'find the Rune window', 'play a file', 'run a command']);
  assert.equal(storedDeck().standardSteps, undefined);
});

test('a change is kept whole over the shipped wording, and dropping it brings that back', (t) => {
  tempDeck(t);
  const shipped = listedSteps()[0];
  setStep({ name: 'open the test deck', do: 'Double-click `{file}`' }, 'C:\\work\\alpha');
  const { changedAt } = listedSteps()[0];
  assert.ok(!Number.isNaN(Date.parse(changedAt)));
  const changed = { ...shipped, do: 'Double-click `{file}`', changedAt, changedFrom: 'C:/work/alpha' };
  assert.deepEqual(listedSteps()[0], changed);
  assert.deepEqual(storedDeck().standardSteps, [changed], 'the other fields are stored too, so an update rewords none of it');
  setStep({ name: 'open the test deck', drop: true });
  assert.deepEqual(listedSteps()[0], shipped);
});

test('new words for a listed step leave one closed notice with both wordings, and nothing else does', (t) => {
  tempDeck(t);
  const long = (char) => ({ do: char.repeat(200), see: char.repeat(200) });
  setStep({ name: 'stop it', ...long('a') }, REPO);
  setStep({ name: 'stop it', fixed: 'the stop button' }, REPO);
  assert.deepEqual(listItems(), [], 'an added step and a new fixed part tell nobody');
  setStep({ name: 'stop it', ...long('b') }, `C:/${'x'.repeat(400)}`);
  const [notice, ...rest] = listItems();
  assert.deepEqual(rest, []);
  assert.match(notice.title, /stop it/);
  for (const words of ['a', 'b']) assert.ok(notice.body.includes(`${words.repeat(200)} → ${words.repeat(200)}`));
  assert.equal(isOpen(notice), false);
  assert.deepEqual(noticesOf(listItems()), [notice]);
  assert.deepEqual(gateHolds(listItems(), { kind: 'signoff', repo: REPO }), { post: [], press: [] });
  setStep({ name: 'stop it', drop: true }, REPO);
  assert.equal(listItems().length, 1, 'a dropped step tells nobody');
});

test('the command marks a changed step with its folder, and says when a folder has no recent steps', async (t) => {
  const url = await deckOnAPort(t);
  const cwd = 'C:/work/no steps here';
  let out = '';
  const say = (text) => (out += text);
  assert.equal(await stepsCommand(['set'], { url, cwd, input: Readable.from(['{"name":"play a file","see":"it plays"}']), say }), 0);
  assert.match(out, /→ it plays\n {2}parts: file\n {2}changed \d{4}-\S+ from C:\/work\/no steps here\n/);
  assert.equal(out.match(/ {2}changed /g).length, 1);
  assert.equal(await stepsCommand(['--recent'], { url, cwd, say }), 0);
  assert.match(out, /recent steps, newest first:\nnone for C:\/work\/no steps here\n$/);
});

test('a missing token file is named, not read as a deck that did not answer', async (t) => {
  tempDeck(t);
  fs.rmSync(secretFile(), { force: true });
  let err = '';
  assert.equal(await stepsCommand([], { url: 'http://127.0.0.1:1', complain: (text) => (err += text) }), 1);
  assert.match(err, /^pilot steps: the deck has no secret at /);
});

test('a step that is not whole, too long or a credential is refused and changes nothing', (t) => {
  tempDeck(t);
  const refused = [
    [{ do: 'Press it', see: 'it stops' }, /name is missing/],
    [{ name: 'stop it' }, /"stop it" needs do/],
    [{ name: 'stop it', do: 'Press it' }, /"stop it" needs see/],
    [{ name: 'stop it', wording: 'Press it' }, /wording is not a field/],
    [{ name: 'stop it', do: 'Press\nit', see: 'it stops' }, /do must be one line/],
    [{ name: 'stop it', do: 'x'.repeat(201), see: 'it stops' }, /at most 200 characters/],
    [{ name: 'stop it', do: 'Press it', see: 'it stops', fixed: 'button' }, /at least 8 characters/],
    [{ name: 'stop it', do: `Paste ghp_${'a1B2'.repeat(9)}`, see: 'it stops' }, /refuses to store this step/],
    [{ name: 'stop it', drop: true }, /no change of yours to drop/],
    [{ name: 'open the test deck' }, /is given no change/],
  ];
  for (const [given, why] of refused) assert.throws(() => setStep(given), why);
  assert.equal(listedSteps().length, 5);
});

test('two changes sent at the same moment are both kept', async (t) => {
  const url = await deckOnAPort(t);
  const set = (step) => stepsCommand(['set'], { url, input: Readable.from([JSON.stringify(step)]), say: () => {} });
  assert.deepEqual(await Promise.all([set({ name: 'stop it', do: 'Press Stop', see: 'it stops' }), set({ name: 'play a file', see: 'it plays: {result}' })]), [0, 0]);
  let out = '';
  assert.equal(await stepsCommand([], { url, say: (text) => (out += text) }), 0);
  assert.match(out, /stop it\n {2}Press Stop → it stops\n {2}parts: none/);
  assert.match(out, /→ it plays: \{result\}\n {2}parts: file, result/);
});

test('a page cannot change a step, and the CLI says why a change was refused', async (t) => {
  const url = await deckOnAPort(t);
  const response = await fetch(`${url}/api/steps`, { method: 'POST', headers: { 'content-type': 'application/json', origin: url }, body: JSON.stringify({ name: 'stop it', do: 'a', see: 'b' }) });
  assert.equal(response.status, 403);
  let err = '';
  const complain = (text) => (err += text);
  assert.equal(await stepsCommand(['set'], { url, input: Readable.from(['{"name":"stop it"}']), complain }), 1);
  assert.match(err, /needs do/);
  assert.equal(await stepsCommand(['set'], { url, input: Readable.from(['not json']), complain }), 2);
  assert.equal(listedSteps().length, 5);
});

test('the recent steps are one repository\'s own, newest first, from the four places', async (t) => {
  tempDeck(t);
  const walk = (repo, login) => postStored({ kind: 'walkthrough', title: 'Look', body: 'Look at it.', url: 'http://127.0.0.1:1', login, screens: ['Look → fine'], repo });
  walk('C:/work/beta', 'beta login');
  const { id } = walk(REPO, 'alpha login');
  await runTool('deck_reply', { id, text: 'Step 1 of 2: press it\nIt worked when it stops' });
  await runTool('deck_reply', { id, text: 'Not a batch' });
  const run = registerRun({ repo: REPO, pid: process.pid });
  await runTool('deck_status', { run: run.id, slug: 'alpha', slices: [{ slice: 'S1', state: 'planned' }], step: 'Turn the key' });
  const recent = recentSteps(REPO);
  assert.deepEqual(recent.map((each) => each.text).sort(), ['It worked when it stops', 'Look → fine', 'Step 1 of 2: press it', 'Turn the key', 'alpha login']);
  assert.deepEqual(recent.map((each) => each.at), recent.map((each) => each.at).sort().reverse());
});
