/**
 * A gate thread draws its evidence block (thread-kinds spec 13, L5): a `gate1`'s and a
 * `gate2`'s fields are drawn as the labelled `<dl class="detail">` a walkthrough's are,
 * above the buttons and not as prose in the body, every value escaped.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE1, KIND_GATE2, KIND_QUESTION, KIND_WALKTHROUGH, NOT_YET, SIGN_OFF } from '../items.mjs';
import { SKIP_IT, skippedSteps } from '../blocked-shape.mjs';
import { takeDefault } from '../store-defaults.mjs';
import { addReply, listItems, postItem, resolveItem } from '../store.mjs';
import { renderDeckPage, renderHomePage, renderThreadPage } from '../ui/render.mjs';
import { postStored, tempDeck, withTicket } from '../testUtils.mjs';

const REPO = path.join('D:', 'work', 'pilot');

const GATE1 = {
  artefact: 'docs/design/thread-kinds/architecture.md',
  sha: '31efcb0',
  locked: 19,
  slices: '| Slice | Delivers |\n| --- | --- |\n| S1 | gate kinds |',
};
const GATE2 = { pr: 'https://github.com/HazzardRust/pilot/pull/250', sha: '0305827', walkthrough: 'itm_0123456789ab' };

// A gate1 names a red ticket and a gate2 a yellow one (ticket-states spec 2), put here first.
// A gate2 naming a walkthrough names a real one on its ticket (walkthrough-surface F1).
const post = (kind, fields) => {
  const evidence = withTicket(fields, REPO, kind === KIND_GATE1 ? 'red' : 'yellow');
  const walk = evidence.walkthrough && postItem({ kind: KIND_WALKTHROUGH, title: 'Try it', body: 'Step one.', repo: REPO, ticket: evidence.ticket });
  return postItem({ kind, title: `A ${kind}`, body: 'The evidence.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices', repo: REPO, ...evidence, ...(walk ? { walkthrough: walk.id } : {}) });
};
const detailOf = (page) => page.match(/<dl class="detail">.*?<\/dl>/s)?.[0] ?? '';
const labelsIn = (detail) => [...detail.matchAll(/<dt>([^<]*)<\/dt>/g)].map((match) => match[1]);
const buttonsIn = (html) => [...html.matchAll(/name="choice" value="([^"]*)"(?![^>]*>Confirm<)/g)].map((match) => match[1]);
const threadOf = (item) => renderThreadPage(item, listItems(), []);

test("a gate1 card's detail lists artefact, sha, locked, parts, part count, branch, surface and ticket as dt/dd pairs", (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE1, GATE1);
  const page = threadOf(gate);
  const detail = detailOf(page);
  assert.deepEqual(labelsIn(detail), ['Artefact', 'SHA', 'Locked', 'Parts', 'Part count', 'Branch', 'Surface', 'Ticket'], 'fields in SPECS order');
  assert.match(detail, /<dt>Part count<\/dt><dd>3<\/dd>/);
  assert.match(detail, /<dd><code>feat\/x<\/code><\/dd>/);
  assert.match(detail, /<dd><code>docs\/design\/thread-kinds\/architecture\.md<\/code><\/dd>/);
  assert.match(detail, /<dd><code>31efcb0<\/code><\/dd>/);
  assert.match(detail, /<dd>19<\/dd>/);
  assert.match(detail, /<td>S1<\/td><td>gate kinds<\/td>/, 'the slice table drawn as a table');
  assert.ok(page.indexOf(detail) < page.indexOf('name="choice"'), 'the block sits above the buttons');
});

test("a gate2 card's detail links the walkthrough id to its thread and the PR", (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE2, GATE2);
  const detail = detailOf(threadOf(gate));
  assert.deepEqual(labelsIn(detail), ['PR', 'SHA', 'Walkthrough', 'Ticket']);
  assert.match(detail, /<a href="https:\/\/github\.com\/HazzardRust\/pilot\/pull\/250"[^>]*>/);
  assert.ok(detail.includes(`<a href="/thread/${gate.walkthrough}">${gate.walkthrough}</a>`), detail);
  const bare = detailOf(threadOf(post(KIND_GATE2, { pr: '#250', sha: '0305827' })));
  assert.deepEqual(labelsIn(bare), ['PR', 'SHA', 'Ticket'], 'no walkthrough row when QA posted none (L19)');
  assert.match(bare, /<dd>#250<\/dd>/);
});

test('a gate card draws Sign off and Not yet and no Dismiss', (t) => {
  tempDeck(t);
  for (const [kind, fields] of [[KIND_GATE1, GATE1], [KIND_GATE2, GATE2]]) {
    post(kind, fields);
    const card = renderHomePage(listItems().filter((item) => item.kind === kind));
    assert.deepEqual(buttonsIn(card).slice(0, 2), [SIGN_OFF, NOT_YET], kind);
    assert.ok(!buttonsIn(card).includes('Dismiss'), `${kind}: no Dismiss button`);
    assert.doesNotMatch(card, /action="\/dismiss-item"/, `${kind}: no Dismiss form`);
    assert.doesNotMatch(card, /<dl class="detail">/, `${kind}: the evidence is the thread page's, as a walkthrough's is`);
  }
});

test('a field value is escaped', (t) => {
  tempDeck(t);
  const detail = detailOf(threadOf(post(KIND_GATE1, {
    ...GATE1,
    artefact: 'docs/<b>a</b>.md',
    slices: '| Slice | Delivers |\n| --- | --- |\n| S1 | <script>x</script> |',
  })));
  assert.doesNotMatch(detail, /<script>|<b>/);
  assert.match(detail, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(detail, /docs\/&lt;b&gt;a&lt;\/b&gt;\.md/);
});

test('a hostile PR or walkthrough value is drawn as text, not as a link or markup', (t) => {
  tempDeck(t);
  // The store refuses these shapes at post; the renderer must hold without that guard.
  const item = { ...post(KIND_GATE2, GATE2), pr: 'javascript:alert(1)', walkthrough: '"><x>' };
  const detail = detailOf(threadOf(item));
  assert.doesNotMatch(detail, /href="javascript:/i);
  assert.doesNotMatch(detail, /<x>|"><x/);
  assert.match(detail, /<dd>javascript:alert\(1\)<\/dd>/);
  assert.match(detail, /&quot;&gt;&lt;x&gt;/);
});

test("a gate thread's kind line reads Gate 1 or Gate 2, as its note does, not the stored kind", (t) => {
  tempDeck(t);
  for (const [kind, fields, name] of [
    [KIND_GATE1, GATE1, 'Gate 1'],
    [KIND_GATE2, GATE2, 'Gate 2'],
  ]) {
    const page = threadOf(post(kind, fields));
    assert.match(page, new RegExp(`<span data-kind="${kind}">${name}</span>`), name);
    assert.doesNotMatch(page, new RegExp(` · ${kind} · `), `no bare ${kind}`);
  }
});

// A gate2 lists the blocking questions it waits on (deck-press-feedback spec 4, L4; yellow-lane L3).
const askOn = (ticket, title) =>
  postItem({ kind: KIND_QUESTION, title, body: 'which?', repo: REPO, options: ['A', 'B'], recommended: 'A', ticket, blocking: true });
const askedIn = (html) => html.match(/<div class="asked">.*?<\/div>/s)?.[0] ?? '';
const cardOf = (gate) => renderDeckPage(listItems(), []).match(new RegExp(`<article[^>]*>(?:(?!</article>).)*/thread/${gate.id}.*?</article>`, 's'))?.[0] ?? '';

test('a gate2 on a ticket with two open questions lists both as links on its page', (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE2, GATE2);
  const first = askOn(gate.ticket, 'Which <b>store</b>?');
  const second = askOn(gate.ticket, 'Which port?');
  const asked = askedIn(renderThreadPage(gate, listItems(), []));
  assert.match(asked, /^<div class="asked">Waits on: /);
  assert.ok(asked.includes(`<a class="ref" href="/thread/${first.id}">Which &lt;b&gt;store&lt;/b&gt;?</a>`), asked);
  assert.ok(asked.includes(`<a class="ref" href="/thread/${second.id}">Which port?</a>`), asked);
  assert.ok(!asked.includes('<b>'), 'the title is escaped');
});

test("the same gate's card lists both", (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE2, GATE2);
  const first = askOn(gate.ticket, 'Which store?');
  const second = askOn(gate.ticket, 'Which port?');
  const asked = askedIn(cardOf(gate));
  assert.ok(asked.includes(`/thread/${first.id}"`) && asked.includes(`/thread/${second.id}"`), asked);
});

test('an answered question still waiting to be closed says so, on the page and the card', (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE2, GATE2);
  const answered = askOn(gate.ticket, 'Which store?');
  askOn(gate.ticket, 'Which port?');
  addReply(answered.id, 'A');
  for (const [where, asked] of [
    ['page', askedIn(renderThreadPage(gate, listItems(), []))],
    ['card', askedIn(cardOf(gate))],
  ]) {
    assert.ok(asked.includes('Which store?</a> (answered, waiting on the pilot)'), `${where}: ${asked}`);
    assert.ok(asked.includes('Which port?</a>') && !asked.includes('Which port?</a> ('), `${where}: the unanswered one is bare`);
  }
});

test('with none open there is no list', (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE2, GATE2);
  assert.ok(!renderThreadPage(gate, listItems(), []).includes('class="asked"'));
  assert.ok(!cardOf(gate).includes('class="asked"'));
  const closed = askOn(gate.ticket, 'Done?');
  addReply(closed.id, 'A');
  resolveItem(closed.id, 'ok');
  assert.ok(!renderThreadPage(gate, listItems(), []).includes('class="asked"'), 'a closed question is not listed');
  postItem({ kind: KIND_QUESTION, title: 'Plain?', body: 'which?', repo: REPO, options: ['A', 'B'], ticket: gate.ticket });
  assert.ok(!renderThreadPage(gate, listItems(), []).includes('class="asked"'), 'a plain question is not listed');
});

test('a question on another ticket is not listed', (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE2, GATE2);
  const other = withTicket({}, REPO, 'yellow');
  askOn(other.ticket, 'Elsewhere?');
  assert.ok(!renderThreadPage(gate, listItems(), []).includes('class="asked"'));
});

const plainOn = (ticket, title, recommended) =>
  postItem({ kind: KIND_QUESTION, title, body: 'which?', repo: REPO, options: ['A', 'B'], ...(recommended ? { recommended } : {}), ticket });

test('a gate1 card lists its open plain questions with defaults', (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE1, GATE1);
  const first = plainOn(gate.ticket, 'Which store?', 'A');
  const second = plainOn(gate.ticket, 'Which port?');
  for (const [where, asked] of [['page', askedIn(renderThreadPage(gate, listItems(), []))], ['card', askedIn(cardOf(gate))]]) {
    assert.match(asked, /^<div class="asked">Waits on: /, where);
    assert.ok(asked.includes(`/thread/${first.id}">Which store?</a> (default: A)`), `${where}: ${asked}`);
    assert.ok(asked.includes(`/thread/${second.id}">Which port?</a> (no default)`), `${where}: ${asked}`);
  }
});

test('a closed question leaves the gate1 list', (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE1, GATE1);
  const first = plainOn(gate.ticket, 'Which store?', 'A');
  const second = plainOn(gate.ticket, 'Which port?');
  for (const each of [first, second]) { addReply(each.id, 'A'); resolveItem(each.id, 'ok'); }
  assert.ok(!renderThreadPage(gate, listItems(), []).includes('class="asked"'));
  assert.ok(!cardOf(gate).includes('class="asked"'));
});

test("a signoff's page and card list the open question its Sign off waits on (QA B2)", (t) => {
  tempDeck(t);
  const signoff = postItem({ kind: 'signoff', title: 'Sign off the plan', body: 'Plan ready.', repo: REPO });
  const asked = plainOn(undefined, 'Which store?', 'A');
  for (const [where, html] of [['page', askedIn(renderThreadPage(signoff, listItems(), []))], ['card', askedIn(cardOf(signoff))]]) {
    assert.ok(html.includes(`/thread/${asked.id}">Which store?</a> (default: A)`), `${where}: ${html}`);
  }
});

test('a closed gate1 lists nothing it waits on, its question still open (QA N1)', (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE1, GATE1);
  plainOn(gate.ticket, 'Which store?', 'A');
  const revised = postItem({ kind: KIND_GATE1, title: 'Revised', body: 'The evidence.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices', repo: REPO, ...GATE1, sliceCount: 3, branch: 'feat/x', surface: false, ticket: gate.ticket });
  const stale = listItems().find((each) => each.id === gate.id);
  assert.equal(stale.resolution, `superseded by ${revised.id}`);
  assert.ok(!renderThreadPage(stale, listItems(), []).includes('class="asked"'), 'page');
  assert.ok(!cardOf(stale).includes('class="asked"'), 'card');
});

// A gate2 lists each step the deck skipped on its ticket (blocking-bar spec 6, L5).
const skipOn = (ticket, command, { answer } = {}) => {
  const { id } = postStored({
    kind: KIND_QUESTION, title: `Blocked: ${command}`, body: `Command: ${command}`, options: ['I ran it', SKIP_IT],
    recommended: SKIP_IT, repo: REPO, ticket, blocking: true, postedAt: new Date(Date.now() - 21 * 60_000).toISOString(), replies: [],
  });
  if (answer) { addReply(id, answer); resolveItem(id, answer); } else takeDefault(id);
  return id;
};

test('each deck skip is listed, a user answer or another ticket is not', (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE2, GATE2);
  const other = withTicket({}, REPO, 'yellow').ticket;
  const first = skipOn(gate.ticket, 'npm publish');
  const second = skipOn(gate.ticket, 'git push');
  skipOn(gate.ticket, 'rm -rf dist', { answer: SKIP_IT });
  skipOn(other, 'terraform apply');
  const found = skippedSteps(listItems(), gate.ticket);
  assert.deepEqual(found.map((step) => step.command).sort(), ['git push', 'npm publish']);
  assert.deepEqual(found.map((step) => step.id).sort(), [first, second].sort());
});

test('the gate2 card and page show Skipped: with the command escaped and its item id linked to the thread', (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE2, GATE2);
  const id = skipOn(gate.ticket, 'npm publish <b>');
  for (const [where, html] of [['page', renderThreadPage(gate, listItems(), [])], ['card', cardOf(gate)]]) {
    assert.ok(html.includes(`Skipped: npm publish &lt;b&gt; (<a class="ref" href="/thread/${id}">${id}</a>)`), where);
    assert.ok(!html.includes('<b>'), `${where}: escaped`);
  }
});

test("the gate's Ticket row shows the title and links the id", (t) => {
  tempDeck(t);
  const gate = post(KIND_GATE1, GATE1);
  const detail = detailOf(threadOf(gate));
  assert.match(detail, new RegExp(`<dt>Ticket</dt><dd><a class="ref" href="/thread/${gate.ticket}">The ticket</a></dd>`), 'the title is the text, the id is in the link (QA D1)');
  assert.ok(!detail.includes(`>${gate.ticket}</a>`), 'the bare id is not the text');
});
