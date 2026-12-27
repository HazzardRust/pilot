/**
 * S8 of ui-design-workflow (spec 10; L3, A2) and S7 of picture-first (spec 8; E13, E14): a surface gate1 owes its
 * `Fonts:`, `Colour means:` and `Reference:` lines, and a review walkthrough a `Differs:` line and an attached pair
 * for each screen its plan was signed with. Both are read off the body, so `postItem` refuses before it writes.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE1, KIND_TICKET, KIND_WALKTHROUGH, SIGN_OFF } from '../items.mjs';
import { DeckRefusal, addReply, listItems, postItem, resolveItem } from '../store.mjs';
import { surfaceGate1Gaps, walkthroughPlanGaps } from '../gate2-evidence.mjs';
import { asFile, shapedTicketBody, takeLive, tempDeck } from '../testUtils.mjs';

const REPO = path.resolve('D:/work/look');
const ARTEFACT = 'docs/design/x/architecture.md';
const LOOK = 'Fonts: Inter, JetBrains Mono\nColour means: red is blocked, green is done';
const PICTURED = `${LOOK}\nReference: side bar: side.png, its row height`;
const file = (name, type = 'image/png') => ({ id: 'med_0123456789ab', type, name, bytes: 1, url: '/media/itm_0123456789ab/med_0123456789ab.png' });
const SIDE = file('side.png');
const referring = (line, files) => surfaceGate1Gaps(true, `${LOOK}\nReference: ${line}`, files);

test('a surface gate1 owes three lines', () => {
  assert.equal(surfaceGate1Gaps(true, 'The artefact.').length, 3);
  assert.deepEqual(surfaceGate1Gaps(true, `The artefact.\n${PICTURED}`, [SIDE]), []);
  assert.equal(surfaceGate1Gaps(true, 'Fonts: Inter\nReference: side bar: side.png', [SIDE]).length, 1, 'one line missing, one gap');
  assert.deepEqual(surfaceGate1Gaps(false, 'The artefact.'), []);
  assert.deepEqual(surfaceGate1Gaps(undefined, 'The artefact.'), []);
});

test('words only is refused', () => {
  for (const words of ['side bar, VS Code', 'side bar: VS Code', 'side bar', ': side.png', '']) {
    const gaps = referring(words, [SIDE]);
    assert.equal(gaps.length, 1, words);
    assert.ok(gaps[0].includes('Reference: <screen>: <file.png>[, <what to copy>]'), 'the gap names the grammar');
  }
});

test('a picture that is not attached is refused', () => {
  for (const files of [undefined, [], [file('other.png')], [file('side.png', 'text/plain')]]) {
    const gaps = referring('side bar: side.png', files);
    assert.equal(gaps.length, 1);
    assert.match(gaps[0], /side bar.*side\.png/, 'the gap names the screen and its file');
  }
  const two = `${PICTURED}\nReference: home: home, light.png`;
  assert.deepEqual(surfaceGate1Gaps(true, two, [SIDE]).map((gap) => /screen home /.test(gap)), [true], 'only the screen without its picture');
  assert.deepEqual(surfaceGate1Gaps(true, two, [SIDE, file('home, light.png')]), [], 'a file name may hold a comma');
});

test('a reason stands in for a picture, an empty one does not', () => {
  assert.deepEqual(referring('none, this changes a sound', []), []);
  for (const empty of ['none', 'none,', 'none ,  ']) assert.equal(referring(empty, []).length, 1, empty);
});

const QA = 'pilot:pilot-qa';
const TWO_SCREENS = { plan: { artefact: ARTEFACT, surface: true, sliceCount: 2, screens: ['side bar', 'home'] } };
const PAIR = file('pair.png');
/** The gaps in QA's walkthrough on a plan signed with two screens. */
const walked = (body, files = [PAIR]) => walkthroughPlanGaps(TWO_SCREENS, { body, files }, QA);
/** That `gaps` is one gap, naming the screen home and `named`. */
const onlyHome = (gaps, named, why) => {
  assert.equal(gaps.length, 1, why);
  assert.match(gaps[0], /\bhome\b/, why);
  assert.ok(gaps[0].includes(named), why);
};

test('a walkthrough without its pairs is refused', () => {
  assert.equal(walked('Look at both.').length, 2, 'one gap per signed screen');
  const side = 'Differs: side bar: pair.png: nothing';
  onlyHome(walked(side), 'Differs: home: <file.png>:');
  for (const short of ['Differs: home: pair.png', 'Differs: home: pair.png:  ', 'Differs: home: nothing', 'Differs: home', 'Differs: homes: pair.png: nothing']) {
    onlyHome(walked(`${side}\n${short}`), 'Differs: home: <file.png>:', short);
  }
  const home = 'Differs: home: home, both.png: the count is missing';
  for (const files of [[PAIR], [PAIR, file('home, both.png', 'text/plain')]]) {
    onlyHome(walked(`${side}\n${home}`, files), 'home, both.png');
  }
  assert.equal(walkthroughPlanGaps(TWO_SCREENS, { body: side }, QA).length, 2, 'no file at all');
});

test('one with its pairs is stored, and needs no difference question', () => {
  assert.deepEqual(walked('Look at both.\r\nDiffers: Side  bar: pair.png: nothing\r\nDiffers: home : pair.png : the count: it is missing'), [], 'two screens in one image');
});

test('a plan with no stored screens owes no pair', () => {
  for (const plan of [{ artefact: ARTEFACT, surface: true }, { artefact: ARTEFACT, surface: true, screens: [] }]) {
    assert.deepEqual(walkthroughPlanGaps({ plan }, { body: 'Look at it.' }, QA), []);
  }
});

test("the pilot's own review walkthrough owes them too, a wizard stage does not", () => {
  for (const author of [undefined, 'pilot']) {
    assert.equal(walkthroughPlanGaps(TWO_SCREENS, { body: 'Look at it.', slice: 'S1' }, author).length, 2);
    assert.deepEqual(walkthroughPlanGaps(TWO_SCREENS, { body: 'Do this.' }, author), []);
  }
});

test('the post path refuses', (t) => {
  tempDeck(t);
  const ticket = takeLive(postItem({ kind: KIND_TICKET, title: 'Look', body: shapedTicketBody('look'), repo: REPO }).id);
  const gate1 = (body, files) => postItem({
    kind: KIND_GATE1, title: 'Gate 1', body, repo: REPO, artefact: ARTEFACT,
    sha: '31efcb0', locked: 1, slices: '| S1 |', sliceCount: 3, branch: 'feat/x', ticket: ticket.id, surface: true, files,
  });
  assert.throws(() => gate1('The artefact.'), (error) => error instanceof DeckRefusal && /Fonts:/.test(error.message)
    && /Colour means:/.test(error.message) && /Reference:/.test(error.message), 'every gap in one refusal');
  assert.equal(listItems().filter((item) => item.kind === KIND_GATE1).length, 0, 'nothing stored');
  const whole = `The artefact.\n${PICTURED}\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices`;
  assert.throws(() => gate1(whole), (error) => error instanceof DeckRefusal && /side\.png/.test(error.message), 'a picture named and not attached');
  assert.equal(gate1(whole, [SIDE]).kind, KIND_GATE1);
});

test('the post path holds a review walkthrough to the screens its plan was signed with', (t) => {
  planSigned(t, 'Reference: side bar: side.png', [SIDE]);
  const ticket = listItems().find((item) => item.kind === KIND_TICKET).id;
  const walk = (body, files) => postItem({ kind: KIND_WALKTHROUGH, title: 'Look', body, repo: REPO, ticket, author: QA, files });
  assert.throws(() => walk('Look at it.', [PAIR]), (error) => error instanceof DeckRefusal && /side bar/.test(error.message));
  assert.equal(listItems().filter((item) => item.kind === KIND_WALKTHROUGH).length, 0, 'nothing stored');
  assert.equal(walk('Look at it.\nDiffers: side bar: pair.png: nothing', [PAIR]).kind, KIND_WALKTHROUGH);
});

/** The plan on a ticket whose surface gate1 with `references` was signed; `older` rewrites the stored body first, as one posted before pictures were owed. */
function planSigned(t, references, files, older) {
  tempDeck(t);
  const ticket = takeLive(postItem({ kind: KIND_TICKET, title: 'Look', body: shapedTicketBody('look'), repo: REPO }).id);
  const gate = postItem({
    kind: KIND_GATE1, title: 'Gate 1', body: `${LOOK}\n${references}\nBase: pilot\nExpected size: 100 changed lines in 1 layer`, repo: REPO, artefact: ARTEFACT,
    sha: '31efcb0', locked: 1, slices: '| S1 |', sliceCount: 1, branch: 'feat/x', ticket: ticket.id, surface: true, files,
  });
  if (older) asFile((deck) => { deck.items.find((item) => item.id === gate.id).body = older; });
  addReply(gate.id, SIGN_OFF);
  resolveItem(gate.id, 'Signed off.');
  return listItems().find((item) => item.id === ticket.id).plan;
}

test('a real picture is stored, and signing keeps the screens', (t) => {
  const twice = 'Reference: side bar: side.png\nReference: home: home.png, the cards\nReference: side bar: open.png';
  assert.deepEqual(planSigned(t, twice, [SIDE, file('home.png'), file('open.png')]).screens, ['side bar', 'home'], 'a screen with two pictures is kept once');
  assert.deepEqual(planSigned(t, 'Reference: none, this changes a sound').screens, []);
  assert.equal('screens' in planSigned(t, 'Reference: none, a sound', [], `${LOOK}\nReference: side bar, VS Code`), false, 'posted before pictures were owed');
});
