/**
 * A message's files as an agent is handed them (deck-media spec 2, A8): one `[file]` line each, with the absolute
 * path it can Read, the user's file name, the type, the size and a recording's length. A text file of 4 KB or less
 * comes whole, fenced; a longer one comes as its first 20 lines, the whole entry at most 1,500 chars. The text is read
 * from disk when the lines are made and never stored, so `deck.json` keeps only the descriptor. A file no longer on
 * disk is one line, `[file removed] <name>`.
 */

import fs from 'node:fs';

import { sizeLabel } from './media-limits.mjs';
import { openMedia, parseMediaUrl } from './media-store.mjs';

const WHOLE_BYTES = 4 * 1024;
const HEAD_LINES = 20;
const HEAD_CHARS = 1500;
/** Enough bytes for 20 lines inside HEAD_CHARS, however the text is encoded. */
const HEAD_READ = HEAD_CHARS * 4;
/** Control characters other than tab and newline, which a terminal or a transcript would act on. */
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f\u0080-\u009f]/g;

/** One line of text from a stored name or type: no line break, no control character. */
const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').replace(CONTROL, '');

/**
 * The user's file name as a field of the line: one line, no invisible format character (a bidi override or a zero
 * width, which could make it read as another name), no `·` that would fake a type or size field, at most 200 chars.
 */
const nameOf = (value) => oneLine(value).replace(/\p{Cf}/gu, '').replace(/·/g, '-').slice(0, 200);

const duration = (ms) => {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** The first `length` bytes of `file` as text, a cut character dropped rather than shown as a replacement. */
function headOf(file, length) {
  const fd = fs.openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(length);
    const read = fs.readSync(fd, bytes, 0, length, 0);
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, read), { stream: true });
  } finally {
    fs.closeSync(fd);
  }
}

/** `text` in a fence longer than any run of backticks it holds, so it cannot close the fence early. */
function fenced(text) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}\n${text}\n${fence}`;
}

/**
 * One file's entry: its line, and for text its whole or its head. It never throws: these lines are printed for a reply
 * the deck has already handed over, so a file that cannot be read is named as such and the rest still printed.
 */
function entryOf(file) {
  const name = nameOf(file?.name);
  try {
    return entryAt(file, name);
  } catch (err) {
    if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return `[file removed] ${name}`;
    return `[file unreadable] ${name}: ${oneLine(err?.code ?? err?.message)}`;
  }
}

function entryAt(file, name) {
  const url = parseMediaUrl(file?.url);
  const found = url && openMedia(url.owner, `${url.id}.${url.ext}`);
  if (!found) return `[file removed] ${name}`;
  const { path: at, size } = found;

  const type = oneLine(file.type);
  const length = Number.isFinite(file.ms) && file.ms > 0 ? ` · ${duration(file.ms)}` : '';
  const line = `[file] ${at} · ${name} · ${type} · ${sizeLabel(size)}${length}`;
  if (!type.startsWith('text/')) return line;
  if (size <= WHOLE_BYTES) return `${line}\n${fenced(headOf(at, size).replace(CONTROL, ''))}`;

  const label = `\nfirst ${HEAD_LINES} lines:\n`;
  const head = headOf(at, HEAD_READ).replace(CONTROL, '').split(/\r?\n/).slice(0, HEAD_LINES).join('\n');
  // The fence is measured on the whole head, then the head is cut to what is left of the 1,500 inside it.
  const room = HEAD_CHARS - line.length - label.length - (fenced(head).length - head.length);
  return `${line}${label}${fenced(head.slice(0, Math.max(0, room)))}`;
}

/** Every file of a message, one entry each, joined by a line; '' for none. */
export function mediaLines(files) {
  if (!Array.isArray(files) || files.length === 0) return '';
  return files.map(entryOf).join('\n');
}
