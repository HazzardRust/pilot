/**
 * links-open S1: an address typed in a message is a link to exactly itself, a written thread link opens its
 * thread, and nothing else a message holds becomes one. Pure: no store, no port, no server.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registered } from '../testUtils.mjs';

const { renderMarkdown, renderMarkdownLine } = await import('../ui/markdown.mjs');
const { cutBody } = await import('../ui/render-cards.mjs');
const { renderHomePage } = await import('../ui/render.mjs');
const { statusView } = await import('../view/status.mjs');
const { cardOf } = await import('../view/queue.mjs');

const THREAD = '/thread/itm_0123456789ab';
const OWN = `http://127.0.0.1:4321${THREAD}`;

const unescape = (html) =>
  html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
/** Every link drawn, as `[where it goes, its words]`. */
const linksOf = (html) =>
  [...html.matchAll(/<a href="([^"]*)" rel="noreferrer noopener">(.*?)<\/a>/g)].map(([, href, words]) => [unescape(href), unescape(words)]);
const countOf = (html) => (html.match(/<a\b/g) ?? []).length;

test('a plain address is one link to exactly itself', () => {
  for (const [text, address] of [
    [`Open it: ${OWN}`, OWN],
    [`Please open it and press **Reopen**: ${OWN}`, OWN],
    [`**Reopen** ${OWN} then wait`, OWN],
    ['<http://a.test/b>', 'http://a.test/b'],
    ['See http://a.test/b.', 'http://a.test/b'],
    ['(see http://a.test/b)', 'http://a.test/b'],
    ['http://a.test/b?a=1&b=2 next', 'http://a.test/b?a=1&b=2'],
    ['https://a.test/x_(y)', 'https://a.test/x_(y)'],
    ['**http://a.test/b**', 'http://a.test/b'],
    ['- http://a.test/b', 'http://a.test/b'],
  ]) {
    assert.deepEqual(linksOf(renderMarkdown(text)), [[address, address]], text);
  }
});

test('two addresses are two links, each to its own', () => {
  const html = renderMarkdown('http://a.test/1 and http://b.test/2');
  assert.deepEqual(linksOf(html).map(([href]) => href), ['http://a.test/1', 'http://b.test/2']);
});

test('what is not an address, or none a browser takes, stays the text posted', () => {
  for (const text of ['xhttp://a.test', 'http://%zz/', 'http://', 'ftp://a.test/b']) {
    assert.equal(renderMarkdown(text), `<p>${text}</p>`);
  }
});

test('nothing from an address reaches the page raw', () => {
  for (const [text, escaped] of [
    ['http://a.test/&lt;b', '&amp;lt;b'],
    ['http://a.test/&quot;b', '&amp;quot;b'],
    ['http://a.test/&#39;b', '&amp;#39;b'],
    ['http://a.test/"onmouseover="x', '&quot;onmouseover=&quot;x'],
  ]) {
    const html = renderMarkdown(text);
    assert.equal(countOf(html), 1, text);
    assert.match(html, /^<p><a href="[^"<>]*" rel="noreferrer noopener">[^"<>]*<\/a><\/p>$/, text);
    assert.ok(html.includes(`${escaped}</a>`), `${text}: ${html}`);
  }
});

test('a written thread link is a link and no other path is', () => {
  assert.deepEqual(linksOf(renderMarkdown(`[the **thread**](${THREAD})`)), [[THREAD, 'the <strong>thread</strong>']]);
  for (const to of [
    '/other', '//evil.test/a', 'javascript:1', '/thread/', '/thread/itm_0123', '/thread/itm_0123456789AB',
    `${THREAD}/x`, `${THREAD}?a=1`, `/${THREAD}`, `/x${THREAD}`, '/thread/../other',
  ]) {
    assert.equal(renderMarkdown(`[words](${to})`), `<p>[words](${to})</p>`);
  }
});

test("an address as a link's words stays one link", () => {
  for (const words of ['http://a.test', '**http://a.test**', 'see *http://a.test* now', '***http://a.test***']) {
    const html = renderMarkdown(`[${words}](http://b.test)`);
    assert.equal(countOf(html), 1, html);
    assert.equal(linksOf(html)[0][0], 'http://b.test/', html);
  }
});

test('a written link to an address with brackets in it goes to all of it', () => {
  const html = renderMarkdown('[http://a.test/x_(y)](http://a.test/x_(y)) after');
  assert.deepEqual(linksOf(html), [['http://a.test/x_(y)', 'http://a.test/x_(y)']]);
  assert.ok(html.endsWith('</a> after</p>'), html);
});

test('an address in code is text, and a refused one is stepped over whole', () => {
  assert.equal(renderMarkdownLine('run `curl http://a.test`'), 'run <code>curl http://a.test</code>');
  assert.equal(countOf(renderMarkdown('```\nhttp://a.test\n```')), 0);
  assert.equal(renderMarkdownLine('http://%[**b**'), 'http://%[**b**');
});

test('an address ends at the code, the emphasis marks and the written link that touch it', () => {
  assert.equal(renderMarkdown('see http://a.test/`id` now'), '<p>see <a href="http://a.test/" rel="noreferrer noopener">http://a.test/</a><code>id</code> now</p>');
  for (const [text, address] of [
    ['~~http://a.test/b~~', 'http://a.test/b'],
    ['http://a.test/b** x', 'http://a.test/b'],
    ['http://a.test/a_b*c x', 'http://a.test/a_b*c'],
  ]) {
    assert.deepEqual(linksOf(renderMarkdown(text)), [[address, address]], text);
  }
  assert.deepEqual(linksOf(renderMarkdown('[[1] http://a.test/p](http://b.test/q)')).map(([href]) => href), ['http://a.test/p', 'http://b.test/q']);
});

test('64 KiB of refused addresses on one line comes back as posted', () => {
  const text = 'http://%['.repeat(Math.ceil(65536 / 9));
  assert.equal(renderMarkdownLine(text), text);
});

test('a long line of addresses is read once, not once per address', (t) => {
  // Counted, not timed: the characters handed to `replace`, which is how the renderer escapes and unescapes.
  // Unescaping to the next space at each address took 8 s for 64 KiB of the second line.
  for (const piece of ['http://%[', 'http://a)&', 'http://a<', '(http://a)&']) {
    const text = piece.repeat(Math.ceil(65536 / piece.length));
    const { replace } = String.prototype;
    let read = 0;
    const spy = t.mock.method(String.prototype, 'replace', function counted(...args) {
      read += this.length;
      return replace.apply(this, args);
    });
    renderMarkdownLine(text);
    spy.mock.restore();
    assert.ok(read < text.length * 12, `${piece}: ${read} characters read for ${text.length}`);
  }
});

const pad = (length) => `${'x'.repeat(length - 1)} `;
/** An open question with `body`. */
const aQuestion = (body) => ({
  id: 'itm_0123456789ab', kind: 'question', title: 'T', body, repo: 'C:/work/alpha', postedAt: '2026-12-26T00:00:00.000Z', replies: [], options: ['A', 'B'],
});

test('a cut never leaves a half address', () => {
  for (const address of ['http://a.test/a/long/path', 'https://a.test/a/long/path', 'www.a.test/a/long/path', 'http://a.test/x_(y)', 'http://a.test/a)b/c']) {
    for (let inside = 1; inside < address.length; inside += 1) {
      const before = pad(400 - inside);
      assert.equal(cutBody(`${before}${address} after`), before, `${inside} of ${address}`);
    }
    const whole = `${pad(400 - address.length)}${address}`;
    assert.equal(cutBody(`${whole} after`), whole);
    assert.equal(cutBody(`${whole}. After`), whole);
    assert.equal(cutBody(whole), whole);
  }
});

test('a cut away from an address is six lines or 400 characters', () => {
  assert.equal(cutBody('x'.repeat(500)), 'x'.repeat(400));
  assert.equal(cutBody('😀'.repeat(401)), '😀'.repeat(400));
  assert.equal(cutBody('1\n2\n3\n4\n5\nhttp://a.test\n7'), '1\n2\n3\n4\n5\nhttp://a.test');
  assert.equal(cutBody(null), '');
  assert.equal(cutBody('a \t\u00a0\n \ufeff'), 'a');
});

test('a cut keeps a written link that closed before it', () => {
  const closed = '[a](http://a.test/b),';
  const body = `${pad(380 - closed.length)}${closed}[b](http://c.test/a/long/path/past/the/cut) x`;
  assert.equal(cutBody(body), `${pad(380 - closed.length)}${closed}[b](`);
});

test('neither card links to a half address', () => {
  const item = aQuestion(`${pad(390)}http://a.test/a/long/path after`);
  const preview = /<div class="preview md">([\s\S]*?)<\/div>/.exec(renderHomePage([item]))[1];
  assert.equal(countOf(preview), 0, preview);
  assert.match(preview, /<p class="more">…<\/p>$/);
  assert.equal(cardOf(item, { items: [item], lanes: {}, tab: null, back: '/', all: false }).excerpt, pad(390));
});

test('a cut sign-off still shows its follow-up whole, once, on both cards', () => {
  const line = 'Follow-up: in 2 days: read the import log, because the first real import runs tomorrow';
  const cardsOf = (kind, body) => {
    const item = { ...aQuestion(body), kind };
    const web = /<div class="preview md">([\s\S]*?)<\/div>/.exec(renderHomePage([item]))[1];
    return { web, rune: cardOf(item, { items: [item], lanes: {}, tab: null, back: '/', all: false }).excerpt };
  };
  const six = '1\n2\n3\n4\n5\n6';
  // Lost to the six lines, and cut in its middle by the 400 characters.
  for (const [body, kept] of [[`${six}\n7\n\n${line}\n\nmore`, six], [`${pad(380)}\n\n${line}\n\nmore`, pad(380).trimEnd()]]) {
    const { web, rune } = cardsOf('gate2', body);
    assert.equal(rune, `${kept}\n\n${line}`);
    assert.equal(web.split('Follow-up:').length, 2, web);
    assert.ok(web.endsWith(`<p>${line}</p><p class="more">…</p>`), web);
  }
  // Already whole in the cut, or on another kind: cut as any body is.
  assert.equal(cardsOf('gate2', `${line}\n${six}`).rune, `${line}\n1\n2\n3\n4\n5`);
  assert.equal(cardsOf('question', `${six}\n${line}`).rune, six);
});

test("a State cell's address stops at >", () => {
  const repo = 'C:/work/alpha';
  const state = 'on <http://x.test> now';
  const run = registered({ id: 'run_000000000001', repo, name: 'alpha', pid: process.pid, startedAt: '2026-12-26T00:00:00.000Z', slices: [{ slice: 'S1', state }] });
  const { rows } = statusView({ items: [], runs: [run], agents: {}, added: [], lanes: { coPilots: {}, switches: {}, records: [] } }, { run: repo });
  assert.deepEqual(rows[0].links.map(({ start, end }) => state.slice(start, end)), ['http://x.test']);
});
