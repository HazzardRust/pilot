/**
 * rune-web-parity S5: what the thread screen's `thread` and `reply` regions send the Rune deck, read against the
 * page's own thread (spec 5, 7): each gate field, a picked-up hand-off, and the words over the box and in its confirms.
 *
 * Pure: no store, no port.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { extraFieldsFor } = await import('../items.mjs');
const { renderThreadPage } = await import('../ui/render.mjs');
const { threadView } = await import('../view/thread.mjs');
const { replyView } = await import('../view/reply.mjs');

const AT = '2026-11-20T09:00:00.000Z';
const TICKET = 'itm_0000000000aa';
const REPO = 'D:/work/pilot';

let minted = 0;
const anItem = (over = {}) => ({
  id: `itm_${String((minted += 1)).padStart(12, '0')}`, kind: 'question', title: 'A thread', body: 'the body', repo: REPO, postedAt: AT, replies: [], ...over,
});
const readsOf = (items) => ({ seq: 1, items, runs: [], numbers: {}, agents: {}, added: [], alerts: {}, lanes: { coPilots: {}, switches: {} }, held: [] });

const unescaped = (html) => html.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const pageOf = (item, items) => renderThreadPage(item, items);
const labelsOf = (html) => [...html.matchAll(/<dt>([^<]*)<\/dt>/g)].map(([, label]) => unescaped(label));

const ticket = anItem({ id: TICKET, kind: 'ticket', title: 'Rune matches [the] web' });
const TABLE = '| S1 | the frame |\n|---|---|\n| S2 | the theme |';
const gate1 = anItem({
  kind: 'gate1', options: ['Sign off', 'Not yet'], ticket: TICKET,
  artefact: 'docs/architecture.md', sha: '1a2b3c4', planVersion: 'abc', locked: 4, slices: TABLE, sliceCount: 2, branch: 'design/x', surface: true,
});
const gate2 = anItem({
  kind: 'gate2', options: ['Sign off', 'Not yet'], ticket: TICKET, pr: 'https://example.test/pull/9', sha: '5d6e7f8', walkthrough: 'itm_0000000000bb',
});

test('every field a gate shows is sent, in the page\'s order', () => {
  const items = [ticket, gate1, gate2];
  assert.deepEqual(threadView(readsOf(items), { id: gate1.id }).evidence, [
    { label: 'Artefact', text: '`docs/architecture.md`' },
    { label: 'SHA', text: '`1a2b3c4`' },
    { label: 'Locked', text: '4' },
    { label: 'Parts', text: TABLE },
    { label: 'Part count', text: '2' },
    { label: 'Branch', text: '`design/x`' },
    { label: 'Surface', text: 'yes: a walkthrough, or a reason line in the gate2' },
    { label: 'Ticket', text: 'Rune matches [the] web', link: `/thread/${TICKET}` },
  ]);
  assert.deepEqual(threadView(readsOf(items), { id: gate2.id }).evidence, [
    { label: 'PR', text: 'https://example.test/pull/9', link: 'https://example.test/pull/9' },
    { label: 'SHA', text: '`5d6e7f8`' },
    { label: 'Walkthrough', text: 'itm_0000000000bb', link: '/thread/itm_0000000000bb' },
    { label: 'Ticket', text: 'Rune matches [the] web', link: `/thread/${TICKET}` },
  ]);
  for (const gate of [gate1, gate2]) {
    const sent = threadView(readsOf(items), { id: gate.id }).evidence.map((row) => row.label);
    assert.deepEqual(sent, labelsOf(pageOf(gate, items)), `${gate.kind}: the page's own rows`);
    assert.ok(sent.length <= extraFieldsFor(gate.kind).length);
  }
});

test('a value that is no link, holds a backtick or is missing', () => {
  const bare = anItem({ kind: 'gate2', pr: '#12', sha: 'a`b' });
  assert.deepEqual(threadView(readsOf([bare]), { id: bare.id }).evidence, [{ label: 'PR', text: '#12' }, { label: 'SHA', text: '`` a`b ``' }]);
  const question = anItem();
  assert.equal('evidence' in threadView(readsOf([question]), { id: question.id }), false, 'a question sends no evidence');
});

test('a gate names what it waits on and what was skipped, as the page does', () => {
  const plain = anItem({ title: 'Which face?', ticket: TICKET, recommended: 'A <b>' });
  const answered = anItem({ title: 'Which order?', ticket: TICKET, replies: [{ from: 'user', text: 'B', repliedAt: AT }] });
  const skippedStep = anItem({
    title: 'Blocked: npm run live', ticket: TICKET, blocking: true, options: ['I ran it', 'Skip it'], recommended: 'Skip it', status: 'resolved', resolution: 'skipped', resolvedAt: AT,
    replies: [{ from: 'user', text: 'Assume the default', default: true, repliedAt: AT }],
  });
  const items = [ticket, plain, answered, skippedStep, gate1, gate2];
  const first = threadView(readsOf(items), { id: gate1.id });
  assert.deepEqual(first.waitsOn, [
    { id: plain.id, title: 'Which face?', standing: '(default: A <b>)' },
    { id: answered.id, title: 'Which order?', standing: '(no default) (answered, waiting on the pilot)' },
  ]);
  const page = unescaped(pageOf(gate1, items).replace(/<a [^>]*>|<\/a>/g, ''));
  assert.ok(page.includes(`Waits on: ${first.waitsOn.map((each) => `${each.title} ${each.standing}`).join(', ')}`), 'the page\'s own line');
  assert.equal('skipped' in first, false, 'a gate1 names none skipped');
  assert.deepEqual(threadView(readsOf(items), { id: gate2.id }).skipped, [{ id: skippedStep.id, command: 'npm run live' }]);
});

test('a picked-up hand-off says so, on that message alone', () => {
  const handoff = anItem({
    kind: 'handoff', options: ['Handoff failed'],
    replies: [{ from: 'user', text: 'Handoff failed', repliedAt: AT, pickedUpAt: AT }, { from: 'pilot', text: 'Noted.', repliedAt: AT }],
  });
  assert.deepEqual(threadView(readsOf([handoff]), { id: handoff.id }).messages.map((each) => each.pickedUpAt), [AT, undefined]);
});

test('the body\'s author, a lesson\'s thread and a chained hand-off\'s line are sent', () => {
  const seen = (over) => { const item = anItem(over); return threadView(readsOf([item]), { id: item.id }); };
  assert.equal(seen({}).author, 'pilot');
  assert.equal(seen({ author: 'pilot:pilot-qa' }).author, 'qa');
  assert.equal(seen({ kind: 'lesson', body: `About ${TICKET}.` }).teaches, TICKET);
  assert.equal(seen({ body: `About ${TICKET}.` }).teaches, undefined, 'a question teaches nothing');
  assert.equal(seen({ kind: 'handoff', next: TICKET }).chainNote, "Typing `/clear` in this repository's terminal starts this run.");
  assert.equal(seen({ kind: 'handoff' }).chainNote, undefined);
});

test('an archived thread reads as any other, and has no box', () => {
  const gone = anItem({ status: 'resolved', resolution: 'Done.', resolvedAt: AT, replies: [{ from: 'user', text: 'Yes', repliedAt: AT }] });
  const view = threadView(readsOf([]), { id: gone.id }, gone);
  assert.deepEqual([view.archived, view.title, view.resolution, view.closedAt, view.messages.length], [true, 'A thread', 'Done.', AT, 1]);
  assert.equal(threadView(readsOf([gone]), { id: gone.id }).archived, false);
  assert.equal(replyView(readsOf([]), { id: gone.id }).mode, 'none');
});

test('each kind asks in its own words: its label, prompt, close sentence and each confirm\'s', () => {
  const GENERIC = ['Your reply', 'Whatever you want the pilot to know.'];
  const VERDICT = ['Your verdict', 'Satisfied, or what is still wrong.'];
  const SENDS = ['Send “Sign off”?', 'Send “Not yet”?'];
  const gate = { options: ['Sign off', 'Not yet'] };
  const failed = { options: ['Handoff failed'] };
  const cases = [
    [{ options: ['Yes'] }, ['Your answer', 'Pick one above, or say what none of them covers.'], 'Close this thread? The pilot goes with its default.', []],
    [{}, ['Your answer', 'Pick one above, or say what none of them covers.'], 'Close this thread?', []],
    [{ run: { command: 'a', program: 'b', args: [], dir: 'c' } }, ['Your answer', 'Say what you want instead, or what is wrong with it.'], 'Close this thread?', []],
    [{ kind: 'user' }, GENERIC, 'Close this thread?', []],
    [{ kind: 'signoff', ...gate }, VERDICT, undefined, SENDS],
    [{ kind: 'gate1', ...gate }, VERDICT, undefined, SENDS],
    [{ kind: 'gate2', ...gate }, VERDICT, undefined, SENDS],
    [{ kind: 'gate2', ...gate, replies: [{ from: 'user', text: 'Sign off', repliedAt: AT }] },
      ['Signed off. The press stands; what you type is a comment for the pilot.', 'A comment for the pilot.'], undefined, SENDS],
    [{ kind: 'walkthrough' }, ['What you saw — one dot point per step', '- step 1 worked\n- step 2 did nothing\n- step 3 showed the wrong output'], undefined, [SENDS[0]]],
    [{ kind: 'lesson', options: ['A'] }, ['Your answer', 'Answer the teacher, or press an option to try it.'], undefined, []],
    [{ kind: 'audit', options: ['none'] }, ['Your pick', 'The ids to post as tickets, for example F1, F3.'], undefined, []],
    [{ kind: 'steps', steps: [{ text: 'Do it' }] }, ['Your question', 'Stuck on a step? Ask here; a read-only helper answers on this thread.'], undefined, []],
    [{ kind: 'handoff', ...failed }, GENERIC, undefined, ['Treat the session this went to as lost, and brief a fresh one from this hand-off?']],
    [{ kind: 'crew-handoff', ...failed }, GENERIC, undefined, ['Treat this agent as lost, and brief a fresh one from its branch?']],
    [{ kind: 'nobody-knows' }, GENERIC, undefined, []],
  ];
  for (const [over, [label, placeholder], ask, asks] of cases) {
    const item = anItem(over);
    const name = `${item.kind} ${JSON.stringify(over)}`;
    const view = replyView(readsOf([item]), { id: item.id });
    assert.deepEqual(view.prompt, { label, placeholder }, name);
    assert.equal(view.close?.ask, ask, name);
    assert.deepEqual(view.options.filter((each) => each.confirm).map((each) => each.ask), asks, name);
    const page = unescaped(pageOf(item, [item]));
    for (const words of [`>${label}</label>`, `placeholder="${placeholder}"`, ...[ask, ...asks].filter(Boolean).map((said) => `<p>${said}</p>`)]) {
      assert.ok(page.includes(words), `${name}: the page says ${words}`);
    }
  }
});
