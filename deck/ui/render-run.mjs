/**
 * A Run card's command, what it runs in, its notes, Run or Stop, and what it printed (run-from-deck spec 1, 4, 7, 8), on
 * the home page's card and the thread alike. `runCard` words every note; the whole command is drawn, never an excerpt,
 * since a press runs all of it. Both buttons are plain forms, so a browser running no script has them too.
 */

import { runCard } from '../run-post.mjs';
import { copyButton, escapeHtml } from './markdown.mjs';

const pre = (text) => `<pre><code>${escapeHtml(text)}</code></pre>`;

const form = (action, label, fields) =>
  `<form class="run-press" method="post" action="${action}" data-in-place>` +
  Object.entries(fields).map(([name, value]) => (value === undefined ? '' : `<input type="hidden" name="${name}" value="${escapeHtml(value)}" />`)).join('') +
  `<button type="submit">${label}</button></form>`;

export function renderRun(item, back) {
  const card = runCard(item, Date.now());
  if (!card) return '';
  const args = card.args.map((arg) => `<code>${escapeHtml(arg)}</code>`).join(' ');
  return [
    `<section class="run-card" data-state="${card.state}">`,
    `<p>agent ${escapeHtml(card.by)} suggests to run:</p>`,
    `<div class="fence">${pre(card.command)}${copyButton(escapeHtml(card.command))}</div>`,
    `<dl><dt>in</dt><dd>${card.name === undefined ? '' : `${escapeHtml(card.name)}, `}<code>${escapeHtml(card.program)}</code></dd>`,
    args && `<dt>arguments</dt><dd>${args}</dd>`,
    `<dt>folder</dt><dd><code>${escapeHtml(card.dir)}</code></dd></dl>`,
    ...card.notes.map((note) => `<p class="run-note">${escapeHtml(note)}</p>`),
    card.output?.trim() ? `<div class="run-output">${pre(card.output)}</div>` : '',
    card.canRun ? form('/run', 'Run', { id: item.id, print: card.print, back }) : '',
    card.canStop ? form('/run/stop', 'Stop', { id: item.id, back }) : '',
    '</section>',
  ].join('');
}
