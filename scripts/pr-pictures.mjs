/**
 * The PR pictures an agent chose for a run's pull request (pr-screenshots L4, A4, A5, A8): the picture list
 * `<run folder>/pr-pictures/list.md`, the rules its files and captions meet, and the marked block they are shown in.
 *
 * `chosenPictures` is the one place that lets a file leave the machine: the host publishes the bytes it returns and
 * nothing else. The set is all or none. No rule here sees what a picture shows; whoever chose it has looked.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { findCredential } from '../deck/credential.mjs';
import { HEAD_BYTES, LIMITS, sizeLabel, sniff } from '../deck/media-limits.mjs';
import { publicGap } from './pr-overview.mjs';

/** @typedef {{ name: string, bytes: Buffer, caption: string }} Picture  `name` is neutral, `picture-1.png`: a real file name is never published */
/** @typedef {{ pictures: Picture[], key: string }} Chosen  `key` is a hash of the captions and bytes, in order */

/** Not `pictures/`, which holds the plan's reference pictures and is never published (A7). */
const FOLDER = 'pr-pictures';
const LIST = 'list.md';
const MOST = 3;
const CAPTION_MAX = 120;
/** One line of the list. A caption takes nothing that could open a tag, a link or a code fence in the published text. */
const LINE = /^!\[(?!\s*~~~)([^[\]<`\x00-\x1f\x7f-\x9f\u2028\u2029]+)\]\(([^()]+)\)$/;
const ADDRESS = /^!\[[^\]]*\]\((https:\/\/[^\s()<>"]+)\)$/;
const BLOCK_END = '<!-- /pilot:pictures -->';
const blockStart = (key) => `<!-- pilot:pictures ${key} -->`;

/** A rule the set breaks: its message is the reason the user reads. */
class Refused extends Error {}

/** `file`'s own stat, never what a link leads to; null when nothing is there. */
const statOf = (file) => fs.lstatSync(file, { throwIfNoEntry: false }) ?? null;

/** The path of `name` when it is a regular file lying directly in `folder`; refused for a path, a link, a folder or a missing file. */
function inFolder(folder, name) {
  const file = path.join(folder, name);
  const bare = !/[\\/:]/.test(name);
  if (!bare || !statOf(file)?.isFile() || path.dirname(fs.realpathSync.native(file)) !== fs.realpathSync.native(folder)) {
    throw new Refused(`${name} is not a file in the ${FOLDER} folder`);
  }
  return file;
}

/** The bytes of picture `name`, read once: what is checked here is what is sent. */
function imageBytes(folder, name) {
  const file = inFolder(folder, name);
  const tooBig = (size) => {
    if (size > LIMITS.image) throw new Refused(`${name} is ${sizeLabel(size)}, at most ${sizeLabel(LIMITS.image)}`);
  };
  tooBig(statOf(file).size);
  const bytes = fs.readFileSync(file);
  tooBig(bytes.length);
  const { kind, ext } = sniff(bytes.subarray(0, HEAD_BYTES));
  if (kind !== 'image') throw new Refused(`${name} is not an image`);
  return { bytes, ext };
}

/** Why `caption` is not for other people, or null: `publicGap`, and what a caption alone has no use for. A credential is named by its kind, never its value. */
function captionGap(caption) {
  if (caption === '') return 'it is empty';
  if (caption.length > CAPTION_MAX) return `${caption.length} characters, at most ${CAPTION_MAX}`;
  const credential = findCredential(caption);
  if (credential !== null) return `it looks like ${credential}`;
  if (/:\/\/|\bwww\./i.test(caption)) return 'a web address';
  if (/\b[a-z]:\/|(?<![^\s"'(])\/+[^\s/]/i.test(caption)) return 'a path';
  return publicGap(caption);
}

function captionOf(text) {
  const caption = text.trim();
  const gap = captionGap(caption);
  if (gap !== null) throw new Refused(`a caption is not for other people: ${gap}`);
  return caption;
}

/**
 * The pictures chosen in the run folder `runDir`, or `{ refused }`, why none of them may be published. No picture list,
 * or an empty one, is no pictures.
 * @param {string} runDir
 * @returns {Chosen | { refused: string }}
 */
export function chosenPictures(runDir) {
  const folder = path.join(runDir, FOLDER);
  try {
    const found = statOf(folder);
    if (found === null) return { pictures: [], key: '' };
    if (!found.isDirectory()) throw new Refused(`${FOLDER} is a link or a file, not a folder`);
    if (statOf(path.join(folder, LIST)) === null) return { pictures: [], key: '' };
    const lines = fs.readFileSync(inFolder(folder, LIST), 'utf8').split(/\r?\n/)
      .map((text, at) => ({ text: text.trim(), at: at + 1 })).filter(({ text }) => text !== '');
    if (lines.length > MOST) throw new Refused(`at most ${MOST}, and ${LIST} has ${lines.length} lines`);
    const pictures = lines.map(({ text, at }, index) => {
      const [, said, name] = LINE.exec(text) ?? [];
      if (name === undefined) throw new Refused(`line ${at} of ${LIST} is not ![<caption>](<file name>), its caption without <, [, ] or a backtick`);
      const caption = captionOf(said);
      const { bytes, ext } = imageBytes(folder, name);
      return { name: `picture-${index + 1}.${ext}`, bytes, caption };
    });
    return { pictures, key: keyOf(pictures) };
  } catch (err) {
    // A file that cannot be read holds the pictures back, never the text.
    return { refused: err instanceof Refused ? err.message : `the ${FOLDER} folder cannot be read (${err.code ?? err.message})` };
  }
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const keyOf = (pictures) => (pictures.length === 0 ? '' : sha256(JSON.stringify(pictures.map(({ caption, bytes }) => [caption, sha256(bytes)]))).slice(0, 16));

/** The block the pull request's text shows `chosen` in, each picture at its address with its caption under it; '' for no pictures. */
export function picturesBlock({ pictures, key }, addresses) {
  if (pictures.length === 0) return '';
  const shown = pictures.map(({ caption }, at) => `![${caption}](${addresses[at]})\n\n${caption}`);
  return [blockStart(key), ...shown, BLOCK_END].join('\n\n');
}

/** The address of each picture of `chosen` in the block `body` shows this very set in; null when it is not on the host yet. */
export function keptAddresses(body, { pictures, key }) {
  const [, after] = String(body ?? '').split(blockStart(key));
  if (pictures.length === 0 || after === undefined || !after.includes(BLOCK_END)) return null;
  const addresses = after.split(BLOCK_END)[0].split(/\r?\n/).flatMap((line) => ADDRESS.exec(line.trim())?.[1] ?? []);
  return addresses.length === pictures.length ? addresses : null;
}
