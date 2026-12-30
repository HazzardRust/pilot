/**
 * The media store (deck-media L2, L3, ADR 0297): a file attached to a thread lives at `<store>/media/<owner>/<med_id>.<ext>`,
 * never in `deck.json`. A message carries only its descriptor. Bytes are written to a `.part` and renamed on commit, so a
 * half upload never becomes a file. A small `<med_id>.json` beside the file holds the descriptor until a reply takes it,
 * since the user's file name is on no other disk record. The kinds and limits are `media-limits.mjs`'s (S2).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import { FOLDER_FULL, HEAD_BYTES, KINDS, LIMITS, OWNER_FULL, claimedKind, limitRefusal, mp4Ms, recordingRefusal, sniff } from './media-limits.mjs';
import { DeckRefusal, findCredential } from './store-core.mjs';
import { storeDir } from './store-dir.mjs';

/** A refusal the user reads under the reply box: `said` is one plain sentence (§2a), `status` its HTTP answer. */
export class MediaRefusal extends DeckRefusal {
  constructor(status, said) {
    super(said, status);
    this.name = 'MediaRefusal';
    this.said = said;
  }
}

export const MAX_FILES = LIMITS.perReply;
const OWNER = /^itm_[0-9a-f]{12}$/;
const MEDIA_ID = /^med_[0-9a-f]{12}$/;
const EXTS = Object.keys(KINDS).join('|');
const FILE = new RegExp(`^(med_[0-9a-f]{12})\\.(${EXTS})$`);
/** The layout's url, `/media/<owner>/<med_id>.<ext>`: the one pattern every other deck module reads it through. */
const URL_OF = new RegExp(`^\\/media\\/(itm_[0-9a-f]{12})\\/(med_[0-9a-f]{12})\\.(${EXTS})$`);

/** The url a descriptor carries for `file` (`<med_id>.<ext>`) of `owner`. */
export const mediaUrl = (owner, file) => `/media/${owner}/${file}`;

/** `{ owner, id, ext }` of a url in the layout, or null for anything else, so stored text never becomes a path. */
export function parseMediaUrl(url) {
  const match = URL_OF.exec(String(url));
  return match ? { owner: match[1], id: match[2], ext: match[3] } : null;
}

/**
 * The files an item shows, in its body or a reply, once each (deck-media A3): a gate2's are the ones the media sweep
 * keeps and the closing report lists. Only a url in the layout (L2) counts.
 */
export function filesShown(item) {
  const said = [item?.files, ...(Array.isArray(item?.replies) ? item.replies.map((reply) => reply?.files) : [])];
  const files = said.flatMap((list) => (Array.isArray(list) ? list : [])).filter((file) => parseMediaUrl(file?.url));
  return files.filter((file, at) => files.findIndex((other) => other.url === file.url) === at);
}

const mediaRoot = () => path.join(storeDir(), 'media');
const folderOf = (owner) => path.join(mediaRoot(), owner);
const refuse = (refusal) => { if (refusal) throw new MediaRefusal(refusal.status, refusal.said); };

/** The committed bytes in `folder` (never a `.part` or a descriptor); 0 for a folder that is not there. */
function bytesIn(folder) {
  let names;
  try {
    names = fs.readdirSync(folder);
  } catch (err) {
    if (err.code === 'ENOENT') return 0;
    throw err;
  }
  return names.filter((name) => FILE.test(name)).reduce((sum, name) => sum + fs.statSync(path.join(folder, name)).size, 0);
}

/** E8: refused when `adding` more bytes would pass the owner's quota, or with `folder` the whole folder's too (one walk, at commit). */
function checkQuota(owner, adding, folder) {
  if (bytesIn(folderOf(owner)) + adding > LIMITS.perOwner) throw new MediaRefusal(409, OWNER_FULL);
  if (!folder) return;
  const owners = fs.existsSync(mediaRoot()) ? fs.readdirSync(mediaRoot()).filter((name) => OWNER.test(name)) : [];
  if (owners.reduce((sum, name) => sum + bytesIn(folderOf(name)), 0) + adding > LIMITS.folder) throw new MediaRefusal(409, FOLDER_FULL);
}

/** How many agent recordings `owner` already holds, read from the descriptors beside them. */
function recordingsHeld(owner) {
  const folder = folderOf(owner);
  return fs.readdirSync(folder).filter((name) => MEDIA_ID.test(name.slice(0, -5)) && name.endsWith('.json')).filter((name) => {
    try {
      const stored = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));
      return stored.by !== 'user' && stored.type === KINDS.mp4.type && fs.existsSync(path.join(folder, `${stored.id}.mp4`));
    } catch (err) {
      if (err.code === 'ENOENT' || err instanceof SyntaxError) return false; // a torn or swept descriptor holds nothing
      throw err;
    }
  }).length;
}

/**
 * The name as the user sees it: the last part of whatever was sent, at most 200 characters, with no control characters and
 * without the direction marks that could make `x[mark]gnp.exe` read as a picture.
 */
function cleanName(name) {
  const last = String(name ?? '').replace(/\p{Bidi_Control}/gu, '').split(/[\\/]/).at(-1).trim();
  if (last === '' || last.length > 200 || /[\u0000-\u001f\u007f]/.test(last)) throw new MediaRefusal(400, 'That file has no name the deck can show.');
  if (findCredential(last)) throw new MediaRefusal(422, 'That file name looks like it holds a credential, so it was not attached.');
  return last;
}

/** The endings an agent's file may keep, by its sniffed extension: its own format's, and for text ones no program runs. */
const AGENT_ENDINGS = { jpg: ['jpg', 'jpeg'], txt: ['txt', 'log', 'md', 'json', 'jsonl', 'csv', 'tsv', 'yaml', 'yml', 'diff', 'patch'] };

/**
 * An agent's file name, with `.<ext>` added when its ending does not fit its bytes, so `fix.bat` is never saved under a
 * name that runs (ADR 0318). Trailing dots and spaces go first: Windows drops them on saving, which would bare the ending.
 */
function agentName(name, ext) {
  const bare = name.replace(/[\s.]+$/, '');
  const dot = bare.lastIndexOf('.');
  if (dot === -1 || (AGENT_ENDINGS[ext] ?? [ext]).includes(bare.slice(dot + 1).toLowerCase())) return bare || name;
  return `${bare}.${ext}`;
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
  checkQuota(owner, length); // early, so a full ticket reads E8 before its bytes are sent; the binding check is at commit

  const agent = by !== 'user';
  const id = `med_${crypto.randomBytes(6).toString('hex')}`;
  const folder = folderOf(owner);
  fs.mkdirSync(folder, { recursive: true });
  const part = path.join(folder, `${id}.part`);
  const sink = fs.createWriteStream(part, { flags: 'wx' });
  try {
    let seen = 0;
    let found = null;
    const judge = (head) => {
      found = sniff(head);
      refuse(limitRefusal(name, length, found, claimedKind(name)));
      // Only the user can attach a download-only file, so an agent never hands them a program it fetched (ADR 0318).
      if (agent && found.kind === 'file') throw new MediaRefusal(415, `${name} can't be attached by an agent. Allowed: PNG, JPEG, GIF, WebP, MP4, text.`);
      // An agent's audio or video is a recording: its kind and size are judged here, its length and count at commit.
      if (agent && found.kind !== 'image' && found.kind !== 'text') refuse(recordingRefusal(name, length, found, 0, 0));
    };
    // A refusal mid-body must not destroy a client's request, which would reset its socket before the sentence is read:
    // the route drains what is left, so the upload is read through an iterator that leaves it open.
    const bytes = fromPath ? fs.createReadStream(source.path) : source.bytes.iterator({ destroyOnReturn: false });
    await pipeline(
      bytes,
      // The kind is judged on the first 64 KB (or the whole of a smaller file), before the rest is written (spec 11).
      async function* count(chunks) {
        let held = [];
        for await (const chunk of chunks) {
          seen += chunk.length;
          if (seen > length) throw new MediaRefusal(400, `Upload of ${name} stopped.`);
          if (found) {
            yield chunk;
            continue;
          }
          held.push(chunk);
          if (seen >= Math.min(HEAD_BYTES, length)) {
            const head = Buffer.concat(held);
            judge(head.subarray(0, HEAD_BYTES));
            held = [];
            yield head;
          }
        }
      },
      sink,
    );
    if (seen !== length || !found) throw new MediaRefusal(400, `Upload of ${name} stopped.`);

    // From here to the rename nothing awaits, so the count and quota checks and the commit are one step on the daemon's
    // single thread (E12): of two uploads crossing a limit together, the second to arrive here is refused.
    if (found.kind === 'text' && findCredential(fs.readFileSync(part, 'utf8'))) {
      throw new MediaRefusal(422, `${name} looks like it holds a credential, so it was not attached.`);
    }
    const ms = found.kind === 'video' ? mp4Ms(part) : null;
    if (agent && found.kind === 'video') refuse(recordingRefusal(name, length, found, ms, recordingsHeld(owner)));
    checkQuota(owner, length, true);

    const { ext, type } = found;
    const descriptor = { id, type, name: agent ? agentName(name, ext) : name, bytes: length, url: mediaUrl(owner, `${id}.${ext}`), ...(ms ? { ms } : {}) };
    // The descriptor first: a file is never on disk without one, and a descriptor without its file is not held.
    fs.writeFileSync(path.join(folder, `${id}.json`), JSON.stringify({ ...descriptor, by: String(by), at: new Date().toISOString() }));
    fs.renameSync(part, path.join(folder, `${id}.${ext}`));
    return descriptor;
  } catch (err) {
    // A refusal on the first chunk can come before the sink has opened its file: wait for it to close, then remove it.
    if (!sink.closed) await new Promise((resolve) => sink.once('close', resolve));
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
  return stat.isFile() ? { path: at, type: KINDS[match[2]].type, size: stat.size } : null;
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
    const at = parseMediaUrl(stored?.url);
    if (!at || at.owner !== owner || !openMedia(owner, `${at.id}.${at.ext}`)) throw new MediaRefusal(400, 'A file on this reply is not one this thread holds. Attach it again.');
    const { id: own, type, name, bytes, url, ms } = stored;
    return { id: own, type, name, bytes, url, ...(ms ? { ms } : {}) };
  });
}
