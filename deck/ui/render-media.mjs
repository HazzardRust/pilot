/**
 * A message's files, drawn from their descriptors (deck-media spec 1, 3, 6; ADR NNNN). An image shows inline, lazy-loaded,
 * and opens full size in a tab of its own. Anything else is a link with its name and size until S5 gives it a player.
 * A descriptor whose url is not the media layout's is drawn as its name alone, so stored text never becomes a link.
 */

import { escapeHtml } from './markdown.mjs';

const MEDIA_URL = /^\/media\/itm_[0-9a-f]{12}\/med_[0-9a-f]{12}\.[a-z0-9]{2,4}$/;

/** A size as the chip shows it: KB under a megabyte, else MB to one place. */
export const sizeLabel = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

function renderFile(file) {
  const name = escapeHtml(String(file?.name ?? 'file'));
  const size = Number.isFinite(file?.bytes) ? ` (${sizeLabel(file.bytes)})` : '';
  if (!MEDIA_URL.test(String(file?.url))) return `<span class="file">${name}${size}</span>`;
  const url = escapeHtml(file.url);
  if (/^image\//.test(String(file.type))) {
    return `<a class="file image" href="${url}" target="_blank" rel="noopener" title="${name}${size}: open full size"><img src="${url}" alt="${name}" loading="lazy" /></a>`;
  }
  return `<a class="file" href="${url}" target="_blank" rel="noopener">${name}${size}</a>`;
}

/** The files row under a message's text; empty when it carries none. */
export function renderFiles(files) {
  return Array.isArray(files) && files.length ? `<div class="files">${files.map(renderFile).join('')}</div>` : '';
}
