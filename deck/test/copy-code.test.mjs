/**
 * S9 of fewest-user-steps (spec 9; L10, A11, A12): every fenced block the web deck shows has a Copy button whose
 * text is the block's own source, escaped into the attribute; a Human step's code span gets the same button, and
 * inline code in prose gets none.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { renderMarkdown } from '../ui/markdown.mjs';
import { renderCard, renderHumanSteps } from '../ui/render-cards.mjs';

const BUTTON = /<button type="button" class="copy" data-copy="([^"]*)">Copy<\/button>/g;
const buttonsIn = (html) => [...html.matchAll(BUTTON)].map(([, text]) => text);
const stepsThread = (...texts) => renderHumanSteps({ id: 'itm_0123456789ab', kind: 'steps', steps: texts.map((text) => ({ text })) });

test('the button carries the block exactly', () => {
  const copied = (block) => buttonsIn(renderMarkdown(block));
  assert.deepEqual(copied("```powershell\nSet-Location C:\\work\nnpm ci --ignore-scripts\n```\n"), ['Set-Location C:\\work\nnpm ci --ignore-scripts']);
  assert.deepEqual(copied('```\none\r\ntwo\r\n```'), ['one\ntwo'], 'CRLF source reads as LF lines');
  assert.deepEqual(copied('```sh\nunclosed\nrest'), ['unclosed\nrest'], 'an unclosed fence is the rest of the text');
  assert.deepEqual(copied('````md\na\n```\nb\n````\nafter'), ['a\n```\nb'], 'a shorter marker inside is a line, up to its own close');
  assert.deepEqual(copied('```\n```'), [], 'an empty block has nothing to copy');
});

test("a block or a step's span holding a hidden character gets no Copy, as in Rune", () => {
  for (const hidden of ['\u0007', '\u0085', '\u00AD', '\u061C', '\u180E', '\u200B', '\u2028', '\u202E', '\u2066', '\uFE0F', '\uFEFF', '\u{E0041}', '\u3164', '\u206F', '\u{E0100}', '\u{1D173}', '\u2800']) {
    const label = `U+${hidden.codePointAt(0).toString(16).toUpperCase()}`;
    assert.deepEqual(buttonsIn(renderMarkdown(`\`\`\`sh\nrm -rf x${hidden}\n\`\`\``)), [], label);
    assert.deepEqual(buttonsIn(stepsThread(`In PowerShell: \`git push${hidden}\``)), [], label);
  }
  assert.deepEqual(buttonsIn(renderMarkdown('```sh\na\tb\n```')), ['a\tb'], 'a tab is seen');
  assert.deepEqual(buttonsIn(stepsThread('In PowerShell: `git push\nrm -rf x`')), [], 'a span drawn inline hides its line break');
});

test("only a Human step's first span is its command", () => {
  const html = stepsThread('In PowerShell: `git push` then check `origin/main`');
  assert.deepEqual(buttonsIn(html), ['git push']);
  assert.match(html, /<code>origin\/main<\/code>/, 'the later span still draws as code');
});

test('every fence gets one, prose code none', () => {
  const html = renderMarkdown('Run `x` first:\n\n```powershell\nGet-Date\nGet-Location\n```\n\nThen `y`.');
  assert.deepEqual(buttonsIn(html), ['Get-Date\nGet-Location']);
  assert.match(html, /<code>x<\/code>/, 'inline code still draws as code');

  const steps = renderHumanSteps({
    id: 'itm_0123456789ab',
    kind: 'steps',
    steps: [{ text: 'In PowerShell: `pilot deck --stop`' }, { text: 'Open the app.' }],
  });
  assert.deepEqual(buttonsIn(steps), ['pilot deck --stop'], "one button, on the step's span");
  assert.match(steps, /In PowerShell: <code>pilot deck --stop<\/code>/, 'the span draws as code');
});

test("the button's text, read back from the attribute, is the block's source", () => {
  const block = '```powershell\n$name = "a & b"\nWrite-Output \'<ok>\'\n```';
  const [attribute] = buttonsIn(renderMarkdown(block));
  const read = attribute.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]);
  assert.equal(read, '$name = "a & b"\nWrite-Output \'<ok>\'');
});

test("a card's preview, a cut of the body, draws its fence with no Copy", () => {
  const body = '```powershell\none\ntwo\nthree\nfour\nfive\nsix\nseven\n```';
  assert.deepEqual(buttonsIn(renderMarkdown(body, { copy: false })), []);
  const card = renderCard({ id: 'itm_0123456789ab', kind: 'question', title: 'Q', body, repo: 'D:/work/x', postedAt: new Date().toISOString(), replies: [], owner: 'pilot' });
  assert.match(card, /<pre><code>one\n/, 'the preview draws the block');
  assert.doesNotMatch(card, /class="copy"/);
});

test('a hostile block stays text', () => {
  const html = renderMarkdown('```\n"><script>alert(1)</script>\n```');
  assert.deepEqual(buttonsIn(html), ['&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;']);
  assert.match(html, /<code>&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;\n<\/code>/);
  assert.doesNotMatch(html, /<script/);

  const step = renderHumanSteps({ id: 'itm_0123456789ab', kind: 'steps', steps: [{ text: 'Run `"><img src=x onerror=alert(1)>`' }] });
  assert.deepEqual(buttonsIn(step), ['&quot;&gt;&lt;img src=x onerror=alert(1)&gt;']);
  assert.doesNotMatch(step, /<img/);
});
