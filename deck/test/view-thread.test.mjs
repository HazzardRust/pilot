/**
 * rune-deck-ui S8: the thread screen's view, `threadView`, read against the HTML thread page (L2, L4).
 *
 * Every test takes its own store directory or none; nothing here touches port 4321 or the real store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';

import { bearer } from '../../hooks/lib/deck-secret.js';
import { deckOnAPort, postStored, tempDeck } from '../testUtils.mjs';

const { addPilotMessage, addReply, archiveOld, listItems, postItem, resolveItem } = await import('../store.mjs');
const { repoKey } = await import('../items.mjs');
const { renderThreadPage } = await import('../ui/render.mjs');
const threadModule = await import('../view/thread.mjs');
const { threadView, titled } = threadModule;
const { readDeck } = await import('../view/reads.mjs');

const AT = '2026-11-20T09:00:00.000Z';
const MINE = path.join('D:', 'work', 'pilot');
const NUMBERS = { [repoKey(MINE)]: 1 };
const RUNS = [{ id: 'run_000000000001', repo: MINE, name: 'pilot', pid: process.pid, startedAt: AT, slices: [] }];
const LANES = { coPilots: {}, switches: {} };

let minted = 0;
const anItem = (over = {}) => ({
  id: `itm_${String((minted += 1)).padStart(12, '0')}`,
  kind: 'question',
  title: 'A question',
  body: 'the body',
  repo: MINE,
  postedAt: AT,
  replies: [],
  ...over,
});

const readsOf = (items) => ({ seq: 1, items, runs: RUNS, numbers: NUMBERS, agents: {}, added: [], alerts: {}, lanes: LANES, held: [] });

/** The page's walk as the user reads it: each arrow's thread id (null when inert) and the X/N beside them. */
function pageWalk(page) {
  const nav = /<nav class="threads" data-live="nav">([\s\S]*?)<\/nav>/.exec(page)[1];
  const arrow = (glyph) => {
    const link = new RegExp(`<a href="/thread/([^"?]+)[^"]*"[^>]*>${glyph}</a>`).exec(nav);
    return link ? decodeURIComponent(link[1]) : null;
  };
  const position = /<span class="position" data-live="position">([^<]*)<\/span>/.exec(page)?.[1] ?? null;
  return { prev: arrow('‹'), next: arrow('›'), position };
}

test('on a thread the tab strip marks the thread\'s own deck, not the one it was opened from (QA-L4)', async () => {
  const { default: tabsRegion } = await import('../view/tabs.mjs');
  const { tabFor, tabsOf } = await import('../tabs.mjs');
  const OTHER = path.join('D:', 'work', 'other');
  const mine = anItem();
  const theirs = anItem({ repo: OTHER });
  const runs = [...RUNS, { id: 'run_000000000002', repo: OTHER, name: 'other', pid: process.pid, startedAt: AT, slices: [] }];
  const reads = { ...readsOf([mine, theirs]), runs, numbers: { ...NUMBERS, [repoKey(OTHER)]: 2 } };
  const tabs = tabsOf(reads.runs, reads.items, reads.agents, reads.added, reads.lanes);
  const chosen = (query) =>
    tabsRegion({ reads, query, tabs, tab: tabFor(tabs, MINE), all: false })
      .tabs.filter((tab) => tab.selected)
      .map((tab) => tab.name);

  assert.deepEqual(chosen({ screen: 'thread', id: theirs.id, run: MINE }), ['other'], 'the thread\'s deck');
  assert.deepEqual(chosen({ screen: 'thread', id: mine.id, run: MINE }), ['pilot']);
  assert.deepEqual(chosen({ screen: 'home', run: MINE }), ['pilot'], 'off a thread, the asked tab');
});

test('the walk is the page\'s walk, open and all=1', () => {
  const open = [anItem({ title: 'one' }), anItem({ title: 'two' }), anItem({ title: 'three' })];
  const settled = anItem({ title: 'settled', resolution: 'Done.', resolvedAt: AT });
  const items = [...open, settled];

  for (const all of [false, true]) {
    for (const item of items) {
      const { nav } = threadView(readsOf(items), { id: item.id, all });
      const page = pageWalk(renderThreadPage(item, items, RUNS, {}, all));
      assert.deepEqual(
        { prev: nav.prev?.id ?? null, next: nav.next?.id ?? null, position: nav.position ?? null },
        page,
        `${item.title}, all=${all}`,
      );
      assert.equal(nav.code, 'pilot', 'the name between the arrows is the deck the thread belongs to');
      assert.equal(nav.run, MINE, 'and Escape goes back to that deck');
    }
  }
});

const OTHER = path.join('D:', 'work', 'other');
const TWO_DECKS = {
  numbers: { ...NUMBERS, [repoKey(OTHER)]: 2 },
  runs: [...RUNS, { id: 'run_000000000002', repo: OTHER, name: 'other', pid: process.pid, startedAt: AT, slices: [] }],
};
const twoDecksOf = (items) => ({ ...readsOf(items), ...TWO_DECKS });

test('an archived thread marks its own deck on the tab strip too, not the one it was opened from', async (t) => {
  tempDeck(t);
  const { default: tabsRegion } = await import('../view/tabs.mjs');
  const { tabFor, tabsOf } = await import('../tabs.mjs');
  const { id } = postStored({ kind: 'question', title: 'archived', body: 'the body', repo: OTHER, postedAt: AT, resolvedAt: AT });
  assert.deepEqual(archiveOld({ now: new Date('2026-12-20T09:00:00.000Z') }).moved, [id], 'the thread has left the live store');

  // An open thread in each deck, so both have a tab to be chosen.
  const reads = twoDecksOf([...listItems(), anItem(), anItem({ repo: OTHER })]);
  const tabs = tabsOf(reads.runs, reads.items, reads.agents, reads.added, reads.lanes);
  const query = { screen: 'thread', id, run: MINE };
  const strip = tabsRegion({ reads, query, tabs, tab: tabFor(tabs, MINE), all: false }).tabs;
  assert.deepEqual(strip.filter((tab) => tab.selected).map((tab) => tab.name), ['other']);
});

test('the walk stays in the thread\'s own deck: it ends at the deck\'s last thread and starts at its first, on the page too', () => {
  const d1 = [anItem({ title: 'd1 first' }), anItem({ title: 'd1 second' })];
  const d2 = [anItem({ title: 'd2 first', repo: OTHER }), anItem({ title: 'd2 second', repo: OTHER })];
  const items = [...d1, ...d2];
  const reads = twoDecksOf(items);

  const last = threadView(reads, { id: d1[1].id }).nav;
  assert.equal(last.next, undefined, 'no arrow into D2 at D1\'s end');
  assert.equal(last.position, '2/2');
  assert.equal(threadView(reads, { id: d1[0].id }).nav.prev, undefined, 'no arrow into D2 at D1\'s start');

  for (const item of items) {
    const { nav } = threadView(reads, { id: item.id });
    const page = pageWalk(renderThreadPage(item, items, TWO_DECKS.runs, {}, false));
    assert.deepEqual({ prev: nav.prev?.id ?? null, next: nav.next?.id ?? null, position: nav.position ?? null }, page, item.title);
    const own = (item.repo === OTHER ? d2 : d1).map((each) => each.id);
    for (const id of [page.prev, page.next]) assert.ok(id === null || own.includes(id), `${item.title} links only its own deck`);
  }
});

test('a thread of no deck walks alone', () => {
  const stray = anItem({ title: 'stray', repo: undefined });
  const other = anItem({ title: 'other stray', repo: undefined });
  const items = [stray, other, anItem({ title: 'in D1' })];
  const { nav } = threadView(twoDecksOf(items), { id: stray.id });
  assert.equal(nav.position, '1/1');
  assert.equal(nav.next, undefined);
  assert.equal(nav.prev, undefined);
});

test('an unknown thread has no view', () => {
  assert.equal(threadView(readsOf([anItem()]), { id: 'itm_ffffffffffff', all: false }), null);
});

/** A page's `/events` stream: how many `changed` events it has been sent. */
function listen(base) {
  const seen = { changed: 0 };
  return new Promise((resolve, reject) => {
    const request = http.get(`${base}/events`, { agent: false }, (response) => {
      response.setEncoding('utf8');
      response.on('data', (chunk) => (seen.changed += chunk.split('event: changed').length - 1));
      resolve({ seen, close: () => request.destroy() });
    });
    request.on('error', reject);
  });
}

const settle = async () => {
  for (let i = 0; i < 30; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

test('reading a thread through /api/view clears its notice, announced once', async (t) => {
  const base = await deckOnAPort(t);
  const item = postItem({ kind: 'question', title: 'Which port?', body: '?', repo: MINE, author: 'pilot' });
  resolveItem(item.id, 'Went with 4400.');
  assert.equal(listItems().find((each) => each.id === item.id).notice, true, 'the close left a notice');
  const page = await listen(base);
  t.after(() => page.close());
  await settle();
  const before = page.seen.changed;

  const read = async () => (await fetch(`${base}/api/view?screen=thread&id=${item.id}`, { headers: bearer() })).json();
  const view = await read();
  await settle();

  assert.equal(view.regions.thread.title, 'Which port?');
  assert.equal(listItems().find((each) => each.id === item.id).notice, undefined, 'the notice is gone');
  assert.equal(page.seen.changed, before + 1, 'one change announced');

  await read();
  await settle();
  assert.equal(page.seen.changed, before + 1, 'a second read has nothing to clear and announces nothing');
});

test('an unknown kind reads: a steps thread\'s body, messages and kind line', (t) => {
  tempDeck(t);
  const named = postItem({ kind: 'question', title: 'Which port?', body: '?', repo: MINE, author: '' });
  // The store refuses `steps` until human-steps lands, so the read is the store's with the kind swapped (as view-route).
  const posted = postItem({ kind: 'question', title: 'Do these', body: `1. **press** it, after ${named.id}`, repo: MINE, author: '' });
  addPilotMessage(posted.id, `Answered on ${named.id}.`, 'pilot');
  const reads = readDeck();
  reads.items = reads.items.map((item) => (item.id === posted.id ? { ...item, kind: 'steps' } : item));

  const view = threadView(reads, { id: posted.id, all: false });

  assert.equal(view.title, 'Do these');
  assert.equal(view.body, `1. **press** it, after [Which port\\?](/thread/${named.id})`, 'markdown kept, the id a link titled');
  assert.equal(view.kindLine.kind, 'human steps · 0 steps', 'counted, as on the page');
  assert.equal(view.kindLine.state, 'the pilot replied');
  assert.equal(view.messages.length, 1);
  assert.equal(view.messages[0].by, 'pilot');
  assert.equal(view.messages[0].text, `Answered on [Which port\\?](/thread/${named.id}).`);
  assert.equal(typeof view.messages[0].at, 'string');
  assert.equal(view.resolution, undefined, 'open: no resolution');
  assert.equal(view.archived, false);
});

// rune-polish S9 (spec 12, A4): a title the deck puts in place of an id is a link to its thread.
const HELD = 'itm_0123456789ab';

const TITLE = [{ id: HELD, title: 'Title' }];

test('a held id becomes a link', () => {
  assert.equal(titled('see itm_0123456789ab', TITLE), 'see [Title](/thread/itm_0123456789ab)');
  assert.equal(titled('see /thread/itm_0123456789ab', TITLE), 'see [Title](/thread/itm_0123456789ab)', 'a bare path too');
  assert.equal(titled(undefined, TITLE), '');
});

test('an id not held, or held with no title, stays as written', () => {
  assert.equal(titled('see itm_ffffffffffff', TITLE), 'see itm_ffffffffffff');
  assert.equal(titled('see itm_0123456789ab', [{ id: HELD, title: '  ' }]), 'see itm_0123456789ab');
});

test('an id already in written link syntax never nests a link', () => {
  const as = (text) => titled(text, TITLE);
  assert.equal(as('[here](/thread/itm_0123456789ab)'), '[here](/thread/itm_0123456789ab)', 'a destination path');
  assert.equal(as('[here](itm_0123456789ab)'), '[here](itm_0123456789ab)', 'a bare destination');
  assert.equal(as('[see itm_0123456789ab](/x)'), '[see Title](/x)', 'link text: the title, escaped, no inner link');
  assert.equal(as('[r]: /thread/itm_0123456789ab'), '[r]: /thread/itm_0123456789ab', 'a reference definition');
  assert.equal(as('<https://h/thread/itm_0123456789ab>'), '<https://h/thread/itm_0123456789ab>', 'an autolink');
  assert.equal(as('at https://h/thread/itm_0123456789ab now'), 'at https://h/thread/itm_0123456789ab now', 'a bare URL');
});

test('inside code the title stays plain', () => {
  const as = (text) => titled(text, TITLE);
  assert.equal(as('run `itm_0123456789ab`'), 'run `Title`', 'a code span');
  assert.equal(as('a ``x ` itm_0123456789ab`` b'), 'a ``x ` Title`` b', 'a span closed by its own run length');
  assert.equal(as('a `` itm_0123456789ab ` b'), 'a `` [Title](/thread/itm_0123456789ab) ` b', 'unequal runs are no span');
  assert.equal(as('`a\n\nitm_0123456789ab`'), '`a\n\n[Title](/thread/itm_0123456789ab)`', 'a span stops at a blank line');
  assert.equal(as('~~~\nitm_0123456789ab\n~~~\nitm_0123456789ab'), '~~~\nTitle\n~~~\n[Title](/thread/itm_0123456789ab)', 'a tilde fence');
  assert.equal(as('```\nitm_0123456789ab'), '```\nTitle', 'an unclosed fence runs to the end');
  assert.equal(as('para\n\n    itm_0123456789ab'), 'para\n\n    Title', 'an indented block');
});

test('an address in code or in a link\'s words keeps its thread path as typed', () => {
  const url = 'http://127.0.0.1:4321/thread/itm_0123456789ab';
  for (const text of [`run \`${url}\``, `~~~\n${url}\n~~~`, `para\n\n    ${url}`, `[${url}](/x)`]) {
    assert.equal(titled(text, TITLE), text);
  }
  assert.equal(threadModule.plainTitled(`${url} itm_0123456789ab`, TITLE), `${url} Title`);
});

test('a title with brackets stays one link', () => {
  const items = [{ id: HELD, title: 'a [b] \\c' }];
  // CommonMark 2.4: every ASCII punctuation character may be backslash-escaped and then reads as itself.
  assert.equal(titled('see itm_0123456789ab.', items), 'see [a \\[b\\] \\\\c](/thread/itm_0123456789ab).');
  const marked = [{ id: HELD, title: '*not* `code` <b>' }];
  assert.equal(titled('itm_0123456789ab', marked), '[\\*not\\* \\`code\\` \\<b\\>](/thread/itm_0123456789ab)');
});

test('Differences: once', () => {
  const items = [{ id: HELD, title: 'Differences: Account note vs. reference' }];
  const out = titled(`Differences: ${HELD}`, items);
  assert.equal(out.match(/Differences\\?:/g).length, 1, 'the prefix is said once');
  assert.equal(out, `Differences: [Account note vs\\. reference](/thread/${HELD})`, 'the link reads the title without its prefix');
});

test('an unmatched prefix keeps the whole title', () => {
  const items = [{ id: HELD, title: 'Differences: X' }];
  assert.equal(titled(`See ${HELD}`, items), `See [Differences\\: X](/thread/${HELD})`);
  assert.equal(titled(`Notes: ${HELD}`, items), `Notes: [Differences\\: X](/thread/${HELD})`, 'a different word before');
});

test('any word repeats once; a glued word, a bare prefix or a different case keeps the title whole', () => {
  const as = (title, text) => titled(text, [{ id: HELD, title }]);
  assert.equal(as('Summary: Foo', `Summary: ${HELD}`), `Summary: [Foo](/thread/${HELD})`);
  assert.equal(as('Differences: X', `NotDifferences: ${HELD}`), `NotDifferences: [Differences\\: X](/thread/${HELD})`, 'a glued word');
  assert.equal(as('Differences:', `Differences: ${HELD}`), `Differences: [Differences\\:](/thread/${HELD})`, 'a title that is only the prefix');
  assert.equal(as('Differences: X', `differences: ${HELD}`), `differences: [Differences\\: X](/thread/${HELD})`, 'a different case');
});

test('the view\'s body carries it', (t) => {
  tempDeck(t);
  const list = postItem({ kind: 'question', title: 'Differences: Account note vs. reference', body: '?', repo: MINE, author: '' });
  const posted = postItem({ kind: 'question', title: 'Walk', body: `1. Differences: ${list.id}`, repo: MINE, author: '' });
  const view = threadView(readDeck(), { id: posted.id, all: false });
  assert.equal(view.body.match(/Differences\\?:/g).length, 1);
});

test('the notification line stays plain', () => {
  const items = [{ id: HELD, title: 'a [b] \\c' }];
  assert.equal(threadModule.plainTitled('see itm_0123456789ab', items), 'see a [b] \\c');
  assert.equal(threadModule.plainTitled('see /thread/itm_0123456789ab', items), 'see a [b] \\c');
});

// deck-shows-every-ask S5 (spec 6): Rune draws where a walkthrough goes, who to be and its whole step list.
test('the view sends the walkthrough\'s detail', () => {
  const screens = Array.from({ length: 8 }, (_, i) => `Screen ${i + 1} → it shows ${i + 1}`);
  const walkthrough = anItem({
    kind: 'walkthrough',
    title: 'Try the quote page',
    url: 'http://127.0.0.1:5173/quotes',
    login: 'the QA account in .env.local',
    dir: 'D:\\work\\pilot',
    screens,
  });
  const question = anItem();
  const reads = readsOf([walkthrough, question]);

  assert.deepEqual(threadView(reads, { id: walkthrough.id }).walkthrough, {
    url: 'http://127.0.0.1:5173/quotes',
    login: 'the QA account in .env.local',
    dir: 'D:\\work\\pilot',
    where: 'D:\\work\\pilot',
    steps: screens,
    folded: false,
    commands: screens.map(() => false),
  });
  assert.equal('walkthrough' in threadView(reads, { id: question.id }), false, 'a question sends none');

  const bare = anItem({ kind: 'walkthrough', title: 'Bare' });
  assert.deepEqual(threadView(readsOf([bare]), { id: bare.id }).walkthrough, { steps: [], folded: false, commands: [] }, 'no field, no key');
});

// rune-web-parity S5: the page folds QA's steps under `All N steps`, so the list is sent, marked folded.
test("QA's walkthrough sends its list folded", () => {
  const screens = ['Run `npm test` → it passes', 'Open the app → the page shows'];
  const listOf = (author) => {
    const walkthrough = anItem({ kind: 'walkthrough', title: 'Try it', shell: 'PowerShell', screens, author });
    const { steps, commands, folded } = threadView(readsOf([walkthrough]), { id: walkthrough.id }).walkthrough;
    return { steps, commands, folded };
  };

  assert.deepEqual(listOf('pilot:pilot-qa'), { steps: screens, commands: [true, false], folded: true });
  assert.deepEqual(listOf('pilot:pilot'), { steps: screens, commands: [true, false], folded: false });
});

// fewest-user-steps S7 (spec 7): the window app draws the shell line the browser draws above a command step.
test('the view sends where a command runs', () => {
  const wizard = anItem({
    kind: 'walkthrough',
    title: 'Run it',
    shell: 'PowerShell',
    dir: 'D:\\work\\pilot',
    screens: ['Open the app → the page shows', 'Run `npm test` → it passes'],
  });
  const sent = threadView(readsOf([wizard]), { id: wizard.id }).walkthrough;
  assert.equal('shell' in sent, false, 'Rune reads where, not shell');
  assert.equal(sent.where, 'PowerShell · D:\\work\\pilot');
  assert.deepEqual(sent.commands, [false, true]);
});

test('a report\'s steps reach the window app', () => {
  const screens = ['Open the page → it loads', 'Press Save → it saves', 'Reload → it stays'];
  const report = anItem({ kind: 'report', title: 'Done', url: 'http://127.0.0.1:5173/', screens });
  const gate2 = anItem({ kind: 'gate2', title: 'Sign off' });
  const question = anItem();
  const reads = readsOf([report, gate2, question]);
  const sent = threadView(reads, { id: report.id }).walkthrough;
  assert.equal(sent.url, 'http://127.0.0.1:5173/');
  assert.deepEqual(sent.steps, screens);
  const sentOf = (over) => {
    const only = anItem({ kind: 'report', title: 'Only', ...over });
    return 'walkthrough' in threadView(readsOf([only]), { id: only.id });
  };
  assert.equal(sentOf({ url: 'http://127.0.0.1:5173/' }), true, 'a url alone is enough');
  assert.equal(sentOf({ screens: ['Open it → it loads'] }), true, 'screens alone are enough');
  assert.equal(sentOf({}), false, 'a bare report sends none');
  assert.equal('walkthrough' in threadView(reads, { id: gate2.id }), false, 'a gate2 sends none');
  assert.equal('walkthrough' in threadView(reads, { id: question.id }), false, 'a question sends none');
});

const SEEN_AT = '2026-11-20T09:05:00.000Z';
const aReply = (over = {}) => ({ from: 'user', text: 'go ahead', repliedAt: AT, ...over });

test('a delivered reply carries its receipt: the kinds the deck knows and the stamp', () => {
  assert.deepEqual(threadModule.seenOf(aReply({ deliveredAt: SEEN_AT, deliveredTo: ['pilot'] })), { by: ['pilot'], at: SEEN_AT });
  assert.deepEqual(threadModule.seenOf(aReply({ deliveredAt: SEEN_AT, deliveredTo: 'qa' })), { by: ['qa'], at: SEEN_AT });
  assert.equal(threadModule.seenOf(aReply({ deliveredTo: ['pilot'] })), undefined, 'no deliveredAt, no receipt');
  assert.deepEqual(
    threadModule.seenOf(aReply({ deliveredAt: SEEN_AT, deliveredTo: ['pilot', '<b>x</b>'] })),
    { by: ['pilot'], at: SEEN_AT },
    'an unknown kind is dropped',
  );
  assert.equal(threadModule.seenOf(aReply({ deliveredAt: SEEN_AT, deliveredTo: ['<b>x</b>'] })), undefined, 'none known, none drawn');
  assert.equal(threadModule.seenOf({ from: 'pilot', text: 'hi', deliveredAt: SEEN_AT, deliveredTo: ['pilot'] }), undefined, 'a crew line has none');
});

test('threadView messages carry seen only when the reply was delivered', () => {
  const item = anItem({
    replies: [aReply({ deliveredAt: SEEN_AT, deliveredTo: ['pilot'] }), aReply({ text: 'second' })],
  });
  const [first, second] = threadView(readsOf([item]), { id: item.id }).messages;
  assert.deepEqual(first.seen, { by: ['pilot'], at: SEEN_AT });
  assert.equal('seen' in second, false);
});

test('a passed reply names each agent it went to, also once the pass took its stamp off (walkthrough-pictures spec 5)', () => {
  const passedOn = ['pilot', 'qa', 'pilot'];
  const item = anItem({ replies: [aReply({ passedOn, deliveredAt: SEEN_AT, deliveredTo: ['pilot'] }), aReply({ passedOn })] });
  const [taken, waiting] = threadView(readsOf([item]), { id: item.id }).messages;
  assert.deepEqual(taken.seen, { by: ['pilot'], at: SEEN_AT, passed: ['qa', 'pilot'] });
  assert.deepEqual(waiting.seen, { by: ['pilot'], at: AT, passed: ['qa', 'pilot'] });
});

// deck-media S6 behaviour 1: a reply with a picture reaches Rune as S1's descriptor, its url relative to the deck, and no bytes.
test('the thread view carries descriptors', async (t) => {
  tempDeck(t);
  const { ingest } = await import('../media-store.mjs');
  const { Readable } = await import('node:stream');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a2dd5f6a0000000049454e44ae426082', 'hex');
  const item = postItem({ kind: 'question', title: 'Which logo?', body: '?', repo: MINE, author: 'pilot' });
  const sent = await ingest(item.id, { bytes: Readable.from([png]), length: png.length, name: 'logo.png' }, 'user');
  addReply(item.id, '', [sent]);

  const [message] = threadView(readDeck(), { id: item.id }).messages;

  assert.equal(message.files.length, 1);
  assert.match(message.files[0].url, /^\/media\/itm_[0-9a-f]{12}\/med_[0-9a-f]{12}\.png$/, 'relative to the deck, never a disk path');
  assert.deepEqual(Object.keys(message.files[0]).sort(), ['bytes', 'id', 'name', 'type', 'url'], 'the descriptor only');
  assert.equal(message.files[0].bytes, png.length, 'its size, not its contents');
  assert.equal(JSON.stringify(message).includes(png.toString('base64')), false, 'no file contents ride the view');
});

// deck-media S14 behaviour 1: the files an agent posts with a deck_post reach Rune on the thread itself, not only on a message.
test('threadView carries the files of a post itself', async (t) => {
  tempDeck(t);
  const { runTool } = await import('../server-tools.mjs');
  const { default: fs } = await import('node:fs');
  const { default: os } = await import('node:os');
  fs.mkdirSync(path.join(os.tmpdir(), 'claude'), { recursive: true });
  const session = fs.mkdtempSync(path.join(os.tmpdir(), 'claude', 'pilot-view-'));
  t.after(() => fs.rmSync(session, { recursive: true, force: true }));
  const pad = path.join(session, 'scratchpad');
  fs.mkdirSync(pad);
  const shot = path.join(pad, 'walk.png');
  fs.copyFileSync(path.join(import.meta.dirname, '..', 'rune', 'assets', 'icon.png'), shot);
  const said = await runTool('deck_post', { kind: 'question', title: 'Here is the page', body: 'It renders.', files: [shot], author: 'pilot:pilot-qa' });
  const id = said.content[0].text.match(/itm_[0-9a-f]{12}/)[0];
  const plain = postItem({ kind: 'question', title: 'No files', body: 'none', repo: MINE, author: 'pilot' });

  const view = threadView(readDeck(), { id });

  assert.equal(view.files.length, 1);
  assert.equal(view.files[0].name, 'walk.png');
  assert.match(view.files[0].url, new RegExp(`^/media/${id}/med_[0-9a-f]{12}\\.png$`));
  assert.equal('files' in threadView(readDeck(), { id: plain.id }), false, 'a post with none carries no files field');
});
