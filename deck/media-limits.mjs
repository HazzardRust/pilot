/**
 * What the deck takes and how much (deck-media S2, A2, A13): the kind a file is, read from its first bytes and never from
 * its name or `Content-Type` (spec 11), the limits per kind, owner and folder, and the plain sentence each refusal says.
 * Any bytes are taken: what the deck cannot show is the `file` kind, stored as it came and only ever downloaded (ADR 0318).
 * MP4 length comes from the `mvhd` box, read in place, so no ffmpeg or ffprobe runs (the slice's prohibition).
 */

import fs from 'node:fs';

const MB = 1024 * 1024;

/** A size as the deck shows it: KB under a megabyte, else MB to one place. */
export const sizeLabel = (bytes) => (bytes >= MB ? `${(bytes / MB).toFixed(1).replace(/\.0$/, '')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Byte limits are in the MB `sizeLabel` prints, so "is 6 MB … at most 5 MB" never reads 4.9 MB over a limit. */
export const LIMITS = Object.freeze({
  image: 5 * MB,
  audio: 50 * MB,
  text: 5 * MB,
  video: 50 * MB,
  file: 50 * MB,
  recording: Object.freeze({ ms: 30_000, bytes: 10 * MB, perTicket: 3 }),
  perReply: 4,
  perOwner: 200 * MB,
  folder: 2 * 1024 * MB,
});

/** How many first bytes the sniff reads: a text file is UTF-8 with no NUL in these. */
export const HEAD_BYTES = 64 * 1024;

const PLURAL = { image: 'Images', audio: 'Audio', text: 'Text files', video: 'Videos', file: 'Files' };
const KIND_NAMES = { png: 'a PNG', jpg: 'a JPEG', jpeg: 'a JPEG', gif: 'a GIF', webp: 'a WebP', mp3: 'an MP3', wav: 'a WAV', m4a: 'an M4A', ogg: 'an OGG', mp4: 'an MP4' };

/** Each extension the deck stores, its served type and its kind: the one table (the store's layout takes its names). */
export const KINDS = Object.freeze({
  png: { type: 'image/png', kind: 'image' },
  jpg: { type: 'image/jpeg', kind: 'image' },
  gif: { type: 'image/gif', kind: 'image' },
  webp: { type: 'image/webp', kind: 'image' },
  mp3: { type: 'audio/mpeg', kind: 'audio' },
  wav: { type: 'audio/wav', kind: 'audio' },
  m4a: { type: 'audio/mp4', kind: 'audio' },
  ogg: { type: 'audio/ogg', kind: 'audio' },
  mp4: { type: 'video/mp4', kind: 'video' },
  txt: { type: 'text/plain; charset=utf-8', kind: 'text' },
  // Download-only: never an extension a double click would start, whatever the file was called.
  pdf: { type: 'application/pdf', kind: 'file' },
  zip: { type: 'application/zip', kind: 'file' },
  bin: { type: 'application/octet-stream', kind: 'file' },
});

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** A ZIP's first entry, or the end record an empty one opens with; a DOCX is one too. */
const ZIP_MAGIC = new Set(['PK\x03\x04', 'PK\x05\x06']);
const ascii = (head, at, length) => head.toString('latin1', at, at + length);
// ISO base media brands: audio-only M4A against the video brands browsers and encoders write. Any other `ftyp` (HEIC,
// QuickTime, 3GP) is not a kind the deck shows.
const AUDIO_BRANDS = new Set(['M4A ', 'M4B ']);
const VIDEO_BRANDS = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash', 'mmp4', 'MSNV']);

/**
 * An MPEG audio frame header: 11 sync bits, a version that is not reserved, a layer that is not reserved (AAC's ADTS has
 * layer 0). `FF FE` is left out: it opens UTF-16 text, and as a frame it could only be Layer I, which is no MP3.
 */
const mpegFrame = (head) => head.length >= 3 && head[1] !== 0xfe && head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x18) !== 0x08 && (head[1] & 0x06) !== 0 && (head[2] & 0xf0) !== 0xf0;

/** An ID3v2 tag: "ID3", a major version of 2 to 4 and a syncsafe size, so a text file opening "ID3 notes" stays text. */
const id3 = (head) => head.length >= 10 && ascii(head, 0, 3) === 'ID3' && head[3] >= 2 && head[3] <= 4 && head.subarray(6, 10).every((byte) => byte < 0x80);

function sniffExt(head) {
  if (head.length >= 8 && head.subarray(0, 8).equals(PNG_MAGIC)) return 'png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
  if (head.length >= 6 && (ascii(head, 0, 6) === 'GIF87a' || ascii(head, 0, 6) === 'GIF89a')) return 'gif';
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') return 'webp';
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WAVE') return 'wav';
  if (head.length >= 4 && ascii(head, 0, 4) === 'OggS') return 'ogg';
  if (head.length >= 12 && ascii(head, 4, 4) === 'ftyp') {
    const brand = ascii(head, 8, 4);
    if (AUDIO_BRANDS.has(brand)) return 'm4a';
    if (VIDEO_BRANDS.has(brand)) return 'mp4';
    return 'bin';
  }
  if (id3(head) || mpegFrame(head)) return 'mp3';
  if (ascii(head, 0, 5) === '%PDF-') return 'pdf'; // before text: a PDF's first 64 KB can be all ASCII
  if (ZIP_MAGIC.has(ascii(head, 0, 4))) return 'zip';
  return isText(head) ? 'txt' : 'bin';
}

/** UTF-8 with no NUL. A multibyte character cut by the end of the head is not a fault (`stream: true`). */
function isText(head) {
  if (head.length === 0 || head.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true });
    return true;
  } catch {
    return false;
  }
}

/** The kind the first bytes say (up to `HEAD_BYTES` of them); bytes the deck cannot show are the `file` kind. */
export function sniff(head) {
  const ext = sniffExt(head);
  return { ext, ...KINDS[ext] };
}

/** The binary kind a file name claims (`a PNG` for `shot.png`), or undefined; a claimed kind its bytes deny is E10. */
export function claimedKind(name) {
  const ext = String(name).split('.').at(-1).toLowerCase();
  return Object.hasOwn(KIND_NAMES, ext) ? KIND_NAMES[ext] : undefined;
}

/**
 * The refusal a file's kind and size earn, as `{ status, said }`, or null when it may be taken. `found` is `sniff`'s
 * answer; `claimed` is `claimedKind(name)`. A name claiming a kind the deck shows, on bytes that are text or only a
 * download, is E10, so a `.png` holding HTML or a program is never taken.
 */
export function limitRefusal(name, bytes, found, claimed) {
  if (claimed && (found.kind === 'text' || found.kind === 'file')) {
    return { status: 415, said: `${name} is not ${claimed}: its contents are not a kind the deck shows.` };
  }
  const most = LIMITS[found.kind];
  if (bytes > most) return { status: 413, said: `${name} is ${sizeLabel(bytes)}. ${PLURAL[found.kind]} can be at most ${sizeLabel(most)}.` };
  return null;
}

/** An agent's recording (A14): MP4 only, its length, size and count per ticket held. `held` counts its ticket's others. */
export function recordingRefusal(name, bytes, found, ms, held) {
  const { recording } = LIMITS;
  if (found.ext !== 'mp4') return { status: 415, said: `${name} can't be attached as a recording. Recordings are MP4 only.` };
  if (bytes > recording.bytes) return { status: 413, said: `${name} is ${sizeLabel(bytes)}. Recordings can be at most ${sizeLabel(recording.bytes)}.` };
  if (ms === null) return { status: 415, said: `${name} has no length the deck can read, so it was not attached.` };
  if (ms > recording.ms) return { status: 409, said: `recording is ${Math.ceil(ms / 1000)} s; at most ${recording.ms / 1000} s.` };
  if (held >= recording.perTicket) return { status: 409, said: `this ticket already has ${recording.perTicket} recordings.` };
  return null;
}

export const OWNER_FULL = 'This ticket already holds 200 MB of media; it frees when the ticket closes.';
export const FOLDER_FULL = "The deck's media folder is full (2 GB); kept media frees 90 days after its ticket closes.";

/** Read `length` bytes at `at`, or null past the end. */
function readAt(fd, at, length) {
  const out = Buffer.alloc(length);
  return fs.readSync(fd, out, 0, length, at) === length ? out : null;
}

/** Each box in `[from, to)` as `{ type, body, end }`; stops at a malformed size. At most 4,096 boxes a level. */
function* boxes(fd, from, to) {
  let at = from;
  for (let seen = 0; at + 8 <= to && seen < 4096; seen += 1) {
    const header = readAt(fd, at, 8);
    if (!header) return;
    let size = header.readUInt32BE(0);
    let body = at + 8;
    if (size === 1) {
      const large = readAt(fd, at + 8, 8);
      if (!large) return;
      size = Number(large.readBigUInt64BE(0));
      body = at + 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < body - at || at + size > to) return;
    yield { type: header.toString('latin1', 4, 8), body, end: at + size };
    at += size;
  }
}

/** The movie's length in ms from its `mvhd` box (or a fragmented file's `mehd`), or null when there is none. */
export function mp4Ms(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return null;
  }
  try {
    const size = fs.fstatSync(fd).size;
    const moov = [...boxes(fd, 0, size)].find((box) => box.type === 'moov');
    if (!moov) return null;
    const inside = [...boxes(fd, moov.body, moov.end)];
    const mvhd = inside.find((box) => box.type === 'mvhd');
    if (!mvhd) return null;
    const head = readAt(fd, mvhd.body, Math.min(32, mvhd.end - mvhd.body));
    if (!head || head.length < 20) return null;
    const v1 = head[0] === 1;
    if (v1 && head.length < 32) return null;
    const scale = head.readUInt32BE(v1 ? 20 : 12);
    const raw = v1 ? head.readBigUInt64BE(24) : BigInt(head.readUInt32BE(16));
    const ticks = raw === 0n || raw === (v1 ? 0xffffffffffffffffn : 0xffffffffn) ? fragmentTicks(fd, inside) : Number(raw);
    if (!scale || !ticks) return null;
    return Math.round((ticks / scale) * 1000);
  } finally {
    fs.closeSync(fd);
  }
}

/** A fragmented MP4's length, from `moov/mvex/mehd`, in the movie's time scale; 0 when it says none. */
function fragmentTicks(fd, inside) {
  const mvex = inside.find((box) => box.type === 'mvex');
  const mehd = mvex && [...boxes(fd, mvex.body, mvex.end)].find((box) => box.type === 'mehd');
  const head = mehd && readAt(fd, mehd.body, Math.min(12, mehd.end - mehd.body));
  if (!head || head.length < 8) return 0;
  if (head[0] === 1) return head.length < 12 ? 0 : Number(head.readBigUInt64BE(4));
  return head.readUInt32BE(4);
}
