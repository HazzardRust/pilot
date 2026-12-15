/**
 * The media store (deck-media L2, L3, ADR NNNN): a file attached to a thread lives at `<store>/media/<owner>/<med_id>.<ext>`,
 * never in `deck.json`. A message carries only its descriptor. Bytes are written to a `.part` and renamed on commit, so a
 * half upload never becomes a file. A small `<med_id>.json` beside the file holds the descriptor until a reply takes it,
 * since the user's file name is on no other disk record. S1 takes PNG and JPEG; S2 widens the kinds and adds the limits.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import { DeckRefusal, findCredential } from './store-core.mjs';
import { storeDir } from './store-dir.mjs';
import { sizeLabel } from './ui/render-media.mjs';

/** A refusal the user reads under the reply box: `said` is one plain sentence (§2a), `status` its HTTP answer. */
export class MediaRefusal extends DeckRefusal {
  constructor(status, said) {
    super(said, status);
    this.name = 'MediaRefusal';
    this.said = said;
  }
}

export const MAX_FILES = 4;
const IMAGE_BYTES = 5 * 1024 * 1024;
const OWNER = /^itm_[0-9a-f]{12}$/;
const MEDIA_ID = /^med_[0-9a-f]{12}$/;
const FILE = /^(med_[0-9a-f]{12})\.(png|jpg|gif|webp|mp3|wav|m4a|ogg|mp4|txt)$/;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', mp4: 'video/mp4', txt: 'text/plain; charset=utf-8' };
const CLAIMED = { png: 'PNG', jpg: 'JPEG', jpeg: 'JPEG' };

/** The kind the first bytes say, never the name's (spec 11). */
function sniff(head) {
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
  return null;
}

const folderOf = (owner) => path.join(storeDir(), 'media', owner);

/** The name as the user sees it: the last part of whatever was sent, at most 200 characters, with no control characters. */
function cleanName(name) {
  const last = String(name ?? '').split(/[\\/]/).at(-1).trim();
  if (last === '' || last.length > 200 || /[\u0000-\u001f\u007f]/.test(last)) throw new MediaRefusal(400, 'That file has no name the deck can show.');
  if (findCredential(last)) throw new MediaRefusal(422, 'That file name looks like it holds a credential, so it was not attached.');
  return last;
}

const removeQuietly = (file) => fs.rmSync(file, { force: true });

/**
 * Take one file into `owner`'s folder and return its descriptor. `source` is a byte stream with its declared length (a
 * client's upload) or a local path (an agent's, S3). Throws `MediaRefusal`; a refusal leaves no file and no `.part`.
 */
export async function ingest(owner, source, by) {
  if (!OWNER.test(owner)) throw new MediaRefusal(400, 'That thread cannot hold files.');
  const name = cleanName(source.name);
  const fromPath = typeof source.path === 'string';
  const length = fromPath ? fs.statSync(source.path).size : source.length;
  if (!Number.isSafeInteger(length) || length < 0) throw new MediaRefusal(411, `Upload of ${name} gave no size.`);
  if (length === 0) throw new MediaRefusal(400, `${name} is empty.`);
  if (length > IMAGE_BYTES) throw new MediaRefusal(413, `${name} is ${sizeLabel(length)}. Images can be at most 5 MB.`);

  const id = `med_${crypto.randomBytes(6).toString('hex')}`;
  const folder = folderOf(owner);
  fs.mkdirSync(folder, { recursive: true });
  const part = path.join(folder, `${id}.part`);
  try {
    let seen = 0;
    const bytes = fromPath ? fs.createReadStream(source.path) : source.bytes;
    await pipeline(
      bytes,
      async function* count(chunks) {
        for await (const chunk of chunks) {
          seen += chunk.length;
          if (seen > length) throw new MediaRefusal(400, `Upload of ${name} stopped.`);
          yield chunk;
        }
      },
      fs.createWriteStream(part, { flags: 'wx' }),
    );
    if (seen !== length) throw new MediaRefusal(400, `Upload of ${name} stopped.`);

    const head = Buffer.alloc(16);
    const handle = fs.openSync(part, 'r');
    try { fs.readSync(handle, head, 0, head.length, 0); } finally { fs.closeSync(handle); }
    const ext = sniff(head);
    if (!ext) {
      const claimed = CLAIMED[path.extname(name).slice(1).toLowerCase()];
      throw claimed
        ? new MediaRefusal(415, `${name} is not a ${claimed}: its contents are not a kind the deck shows.`)
        : new MediaRefusal(415, `${name} can't be attached. Allowed: PNG, JPEG.`);
    }

    const descriptor = { id, type: TYPES[ext], name, bytes: length, url: `/media/${owner}/${id}.${ext}` };
    // The descriptor first: a file is never on disk without one, and a descriptor without its file is not held.
    fs.writeFileSync(path.join(folder, `${id}.json`), JSON.stringify({ ...descriptor, by: String(by), at: new Date().toISOString() }));
    fs.renameSync(part, path.join(folder, `${id}.${ext}`));
    return descriptor;
  } catch (err) {
    removeQuietly(part);
    removeQuietly(path.join(folder, `${id}.json`));
    if (err instanceof MediaRefusal) throw err;
    if (fromPath) throw err;
    throw new MediaRefusal(400, `Upload of ${name} stopped.`);
  }
}

/**
 * The file a media URL names, found from the URL alone (L3): both parts are checked against the layout's patterns before
 * any path is built, so no request text other than an exact owner id and media file name reaches the disk. Null when
 * either part is outside the layout or no such file is there.
 */
export function openMedia(owner, file) {
  const match = FILE.exec(String(file));
  if (!OWNER.test(String(owner)) || !match) return null;
  const at = path.join(folderOf(owner), `${match[1]}.${match[2]}`);
  let stat;
  try {
    stat = fs.statSync(at);
  } catch {
    return null;
  }
  return stat.isFile() ? { path: at, type: TYPES[match[2]], size: stat.size } : null;
}

/** The descriptors of `ids`, each one this owner holds, at most four (E3). Throws `MediaRefusal` (400) otherwise. */
export function descriptorsFor(owner, ids) {
  if (ids.length > MAX_FILES) throw new MediaRefusal(400, 'A reply takes at most 4 files.');
  if (new Set(ids).size !== ids.length) throw new MediaRefusal(400, 'A reply names the same file twice.');
  return ids.map((id) => {
    let stored = null;
    if (OWNER.test(String(owner)) && MEDIA_ID.test(String(id))) {
      try {
        stored = JSON.parse(fs.readFileSync(path.join(folderOf(owner), `${id}.json`), 'utf8'));
      } catch (err) {
        if (err.code !== 'ENOENT' && !(err instanceof SyntaxError)) throw err; // a torn descriptor is not held
      }
    }
    if (!stored || !openMedia(owner, stored.url.split('/').at(-1))) throw new MediaRefusal(400, 'A file on this reply is not one this thread holds. Attach it again.');
    const { id: own, type, name, bytes, url } = stored;
    return { id: own, type, name, bytes, url };
  });
}
