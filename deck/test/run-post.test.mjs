/** run-from-deck S2: what a Run card may hold at post, and what a deck draws of it. Reads this folder; writes nothing. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { DeckRefusal } from '../deck-refusal.mjs';
import { printOf, runCard, runFields } from '../run-post.mjs';

const HERE = import.meta.dirname;
const HOUR = 3_600_000;
const POSTED = '2027-01-01T10:00:00.000Z';
const at = (hours) => Date.parse(POSTED) + hours * HOUR;

/** Stands in for `programFor`: node by name, one line only when asked for as `oneline`. */
function find({ program, args }) {
  if (program === 'gone') throw new DeckRefusal('no program gone');
  return { program: process.execPath, args, takesLines: program !== 'oneline', name: program };
}
const RUN = { command: 'node -v', program: 'node', dir: HERE };
const post = (run = {}, beside = {}) => ({ kind: 'question', title: 'Check node', body: 'Shows the version.', run: { ...RUN, ...run }, ...beside });
const refused = (fields, says) => assert.throws(() => runFields(fields, find), (err) => err instanceof DeckRefusal && says.test(err.message), String(says));

test('a bad post is refused', () => {
  refused(post({ program: 'gone' }), /no program gone/);
  refused(post({ program: 'oneline', command: 'echo 1\necho 2' }), /one line/);
  for (const hidden of ['\u200b', '\u202e', '\u2066', '\u00ad', '\r', '\0', '\u3164', '\u{e0041}', '\ud800']) {
    refused(post({ command: `echo a${hidden}b` }), /can't see/);
    refused(post({ args: ['-e', `a${hidden}b`] }), /can't see/);
  }
  refused(post({ command: 'x'.repeat(4_001) }), /at most 4000/);
  refused(post({ args: ['x'.repeat(500), 'y'.repeat(500)] }), /at most 1000/);
  refused(post({ args: ['a\nb'] }), /one line/);
  refused(post({ dir: 'deck' }), /full path/);
  refused(post({ dir: undefined }), /needs run's dir/);
  refused(post({ dir: path.join(HERE, 'no-such-folder') }), /not a folder/);
  refused(post({ dir: import.meta.filename }), /not a folder/);
  refused(post({}, { body: 'x'.repeat(201) }), /at most 200/);
  refused(post({}, { body: 'one\ntwo' }), /one line/);
  refused(post({}, { body: '' }), /needs body/);
  refused(post({ command: `curl -H "x: ghp_${'a1'.repeat(18)}"` }), /a GitHub token/);
  refused(post({ args: ['--password', 'x9f3k2m1'] }), /--password/);
  for (const [name, value] of [['recommended', 'Yes'], ['options', ['Yes']], ['proposal', true], ['blocking', false]]) {
    refused(post({}, { [name]: value }), new RegExp(`takes no ${name}`));
  }
  refused(post({}, { kind: 'report' }), /only a question/);
  refused(post({}, { title: 'Blocked: rm x' }), /Blocked step/);
  refused(post({ rights: true }), /nothing else/);
  refused(post({ admin: 'yes' }), /admin is true/);
  refused({ ...post(), run: null }, /an object/);
});

test('a network folder is refused with its reason', { skip: process.platform !== 'win32' }, () => {
  for (const dir of ['\\\\server\\share', '//server/share', '\\\\?\\C:\\Windows']) refused(post({ dir }), /network folder/);
  refused(post({ dir: '\\Windows' }), /full path/);
});

test('a good post keeps the command as written and the full path found', () => {
  const command = `${'é "$x" %OS% & 日本\n\t'.padEnd(4_000, 'x')}`;
  assert.deepEqual(runFields(post({ command, args: ['-e'] }), find).run, { command, program: process.execPath, args: ['-e'], dir: HERE, name: 'node' });
  const plain = { kind: 'question', title: 't', body: 'b', options: ['Yes'] };
  assert.equal(runFields(plain, find), plain, 'a question with no run is untouched');
});

test('the fingerprint moves with every value that reaches the program', () => {
  const run = { command: 'a', program: 'b', args: ['c'], dir: 'd' };
  const prints = [run, { ...run, command: 'x' }, { ...run, program: 'x' }, { ...run, args: ['x'] }, { ...run, args: ['c', ''] }, { ...run, dir: 'x' }, { ...run, admin: true }].map(printOf);
  assert.equal(new Set(prints).size, prints.length);
  assert.equal(printOf({ ...run, admin: false }), prints[0]);
});

const item = (ran, beside = {}) => ({ kind: 'question', author: 'qa', postedAt: POSTED, replies: [], run: { command: 'é', program: 'P', args: [], dir: 'D' }, ...(ran ? { ran } : {}), ...beside });
const PRESSED = { pressedAt: '2027-01-01T11:00:00.000Z' };

test('a waiting card offers Run for 24 hours, and names what is not plain ASCII', () => {
  const card = runCard(item(), at(24) - 1);
  assert.deepEqual([card.by, card.state, card.canRun, card.canStop], ['qa', 'waiting', true, false]);
  assert.match(card.notes.join('\n'), /last argument[^]*é \(U\+00E9\)[^]*as if you said yes/);
  assert.equal(runCard(item(), at(24)).canRun, false);
  assert.match(runCard(item(), at(24)).notes.join('\n'), /over 24 hours/);
  assert.equal(runCard(item(undefined, { postedAt: 'soon' }), at(1)).canRun, false, 'an unreadable date is too old');
  assert.equal(runCard(item(undefined, { resolvedAt: POSTED }), at(1)).canRun, false);
  assert.equal(runCard({ kind: 'question' }, at(1)), null);
});

test('a card says how its run stands, in every state', () => {
  const states = [
    [{ state: 'starting' }, true, /Starting/],
    [{ state: 'running', startedAt: POSTED }, true, /Running since/],
    [{ state: 'running', startedAt: POSTED, stopAt: POSTED }, false, /Stop pressed/],
    [{ state: 'finished', code: 0, output: '\n' }, false, /exit code 0[^]*printed nothing/],
    [{ state: 'failed', code: 3, output: 'no', cut: true }, false, /exit code 3[^]*last 2000/],
    [{ state: 'failed', code: 3, withheld: 'a JWT' }, false, /withheld: it looks like it holds a JWT/],
    [{ state: 'stopped', output: 'x' }, false, /Stopped[^]*can't see/],
    [{ state: 'unconfirmed' }, false, /may still be running/],
    [{ state: 'not-started', why: 'the folder is gone.' }, false, /Not started: the folder is gone/],
    [{ state: 'unknown' }, false, /unknown[^]*won't run again/],
  ];
  for (const [ran, canStop, says] of states) {
    const card = runCard(item({ ...PRESSED, endedAt: POSTED, ...ran }), at(1));
    assert.deepEqual([card.state, card.canRun, card.canStop, card.output], [ran.state, false, canStop, ran.output], ran.state);
    assert.match(card.notes.join('\n'), says);
    assert.match(card.notes.join('\n'), /Run pressed 2027-01-01/);
  }
});
