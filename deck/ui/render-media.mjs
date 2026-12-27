/**
 * A message's files, drawn from their descriptors (deck-media spec 1, 3, 6, 15; §2a E9 E10 E11; A11; ADR 0297). An image
 * shows inline, lazy-loaded, and opens in front of the page (`js/media.mjs`'s `watchViewer`); its link is for a browser
 * running no script, and for a new tab when asked for. Audio and video get the browser's own player, `preload="none"` so
 * nothing loads until it is played, with its speed entry turned off: the user dropped speed at Gate 2, so spec 3 is play,
 * seek and volume. A text file is a link that opens its source in a tab, with a download beside it. A download-only file
 * (kind `file`) is one link that saves it under its own name, with no `target`: the deck never opens it (ADR NNNN).
 *
 * Each picture and player sits in a `<figure data-media="<id>">`. Its `media-box` also holds two quiet boxes, hidden:
 * removed (E9) and could not be shown (E10). `js/media.mjs`'s `watchPlayers` shows one, over the space the file had
 * (spec 21), by setting `data-state` when the file will not load, and `keepMedia` carries a played node through a page
 * update by that id. Under it are the file's name, a download (spec 18) and, for a video, the bigger view (spec 16).
 *
 * A descriptor whose url is not the media layout's is drawn as its name alone, so stored text never becomes a link.
 */

import { KINDS, sizeLabel } from '../media-limits.mjs';
import { parseMediaUrl } from '../media-store.mjs';
import { escapeHtml } from './markdown.mjs';

/** The two boxes a figure shows in place of a file that will not load: removed (E9), or there but unplayable (E10). */
const quietBoxes = (name, size, url) =>
  `<p class="media-removed">${name}${size} was removed when its ticket closed.</p>` +
  `<p class="media-broken">${name} could not be shown. <a href="${url}" target="_blank" rel="noopener">Open in browser</a></p>`;

const symbol = (path) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}" /></svg>`;
const DOWNLOAD = symbol('M8 2v8M4.5 6.5 8 10l3.5-3.5M2.5 13.5h11');
const BIGGER = symbol('M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9');

const download = (name, url) => `<a class="download" href="${url}" download="${name}" aria-label="Download ${name}" title="Download ${name}">${DOWNLOAD}</a>`;

/** A stored name on one line, without the direction marks that could make `x[mark]gnp.exe` read as a picture. */
const plainName = (name) => String(name ?? 'file').replace(/\p{Bidi_Control}/gu, '').replace(/\s+/g, ' ');

/** The file's name with what can be done with it beside it. */
const caption = (name, size, url, kind) =>
  `<figcaption><span class="player-name">${name}${size}</span>` +
  (kind === 'video' ? `<button type="button" class="bigger" aria-label="Bigger view of ${name}" title="Bigger view">${BIGGER}</button>` : '') +
  `${download(name, url)}</figcaption>`;

function renderFile(file) {
  const name = escapeHtml(plainName(file?.name));
  const size = Number.isFinite(file?.bytes) ? ` (${sizeLabel(file.bytes)})` : '';
  const at = parseMediaUrl(file?.url);
  if (!at) return `<span class="file">${name}${size}</span>`;
  const url = escapeHtml(file.url);
  if (KINDS[at.ext].kind === 'file') return `<a class="file" href="${url}" download="${name}" title="Download ${name}">${name}${size}</a>`;
  const kind = /^(image|audio|video)\//.exec(String(file.type))?.[1];
  if (!kind) return `<span><a class="file" href="${url}" target="_blank" rel="noopener">${name}${size}</a>${download(name, url)}</span>`;
  const media =
    kind === 'image'
      ? `<a class="file image" href="${url}" target="_blank" rel="noopener" title="${name}${size}: open full size"><img src="${url}" alt="${name}" loading="lazy" /></a>`
      : `<${kind} controls controlslist="noplaybackrate" preload="none" src="${url}" aria-label="${name}"></${kind}>`;
  return (
    `<figure class="media ${kind === 'image' ? kind : `player ${kind}`}" data-media="${at.id}"><div class="media-box">${media}${quietBoxes(name, size, url)}</div>` +
    `${caption(name, size, url, kind)}</figure>`
  );
}

/** The files row under a message's text; empty when it carries none. */
export function renderFiles(files) {
  return Array.isArray(files) && files.length ? `<div class="files">${files.map(renderFile).join('')}</div>` : '';
}
