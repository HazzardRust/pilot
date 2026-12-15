/**
 * A message's files, drawn from their descriptors (deck-media spec 1, 3, 6, 15; §2a E9 E10 E11; A11; ADR NNNN). An image
 * shows inline, lazy-loaded, and opens full size in a tab of its own. Audio and video get the browser's own player,
 * `preload="none"` so nothing loads until it is played, with speed chips beside it (A11), because Chromium hides an
 * audio's speed in a menu. Anything else is a link with its name and size.
 *
 * Each picture and player sits in a `<figure data-media="<id>">` that also holds its two quiet boxes, hidden: removed
 * (E9) and could not be shown (E10). `js/media.mjs`'s `watchPlayers` shows one by setting `data-state` when the file will
 * not load, and `keepMedia` carries a played node through a page update by that id.
 *
 * A descriptor whose url is not the media layout's is drawn as its name alone, so stored text never becomes a link.
 */

import { escapeHtml } from './markdown.mjs';

const MEDIA_URL = /^\/media\/itm_[0-9a-f]{12}\/(med_[0-9a-f]{12})\.[a-z0-9]{2,4}$/;

/** The speeds the chips offer (spec 3, A11); 1 is the one a fresh player plays at. */
const SPEEDS = ['0.5', '1', '1.5', '2'];

/** A size as the chip shows it: KB under a megabyte, else MB to one place. */
export const sizeLabel = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** The two boxes a figure shows in place of a file that will not load: removed (E9), or there but unplayable (E10). */
const quietBoxes = (name, size, url) =>
  `<p class="media-removed">${name}${size} was removed when its ticket closed.</p>` +
  `<p class="media-broken">${name} could not be shown. <a href="${url}" target="_blank" rel="noopener">Open in browser</a></p>`;

const speedChips = () =>
  `<span class="speed" role="group" aria-label="Playback speed">${SPEEDS.map((rate) => `<button type="button" data-rate="${rate}" aria-pressed="${rate === '1'}">${rate}×</button>`).join('')}</span>`;

function renderFile(file) {
  const name = escapeHtml(String(file?.name ?? 'file'));
  const size = Number.isFinite(file?.bytes) ? ` (${sizeLabel(file.bytes)})` : '';
  const match = MEDIA_URL.exec(String(file?.url));
  if (!match) return `<span class="file">${name}${size}</span>`;
  const url = escapeHtml(file.url);
  const kind = /^(image|audio|video)\//.exec(String(file.type))?.[1];
  if (kind === 'image') {
    return (
      `<figure class="media image" data-media="${match[1]}"><a class="file image" href="${url}" target="_blank" rel="noopener" title="${name}${size}: open full size">` +
      `<img src="${url}" alt="${name}" loading="lazy" /></a>${quietBoxes(name, size, url)}</figure>`
    );
  }
  if (kind) {
    return (
      `<figure class="media player ${kind}" data-media="${match[1]}"><${kind} controls preload="none" src="${url}" aria-label="${name}"></${kind}>` +
      `<figcaption><span class="player-name">${name}${size}</span>${speedChips()}</figcaption>${quietBoxes(name, size, url)}</figure>`
    );
  }
  return `<a class="file" href="${url}" target="_blank" rel="noopener">${name}${size}</a>`;
}

/** The files row under a message's text; empty when it carries none. */
export function renderFiles(files) {
  return Array.isArray(files) && files.length ? `<div class="files">${files.map(renderFile).join('')}</div>` : '';
}
