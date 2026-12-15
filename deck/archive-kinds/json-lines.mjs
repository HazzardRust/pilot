/**
 * A JSON-lines file for the archive kinds, one entry per line: its object, or null for a blank, torn or non-object
 * line; [] for a file that cannot be read. Its default export is no kind, so `archive.mjs` skips it as a helper.
 *
 * Each file's ended lines are held by path in this module (archive-speed S3), so it lives in the process that reads
 * the archive, the view worker: a file that only grew is read on from the last line end, and one that shrank, was
 * replaced (a new file id or birth time) or changed in place at the same size and a new mtime is read whole.
 */

import fs from 'node:fs';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function entryOf(line) {
  if (!line.trim()) return null;
  try {
    const parsed = JSON.parse(line);
    return isObject(parsed) ? parsed : null;
  } catch {
    // A torn line is one the writer is still ending; it is not a row.
    return null;
  }
}

/** Path → { ino, birth, size, mtime, ended (bytes up to the last line end), entries (one per ended line), tail }. */
const held = new Map();

/** The bytes of `file` from `start` to `end`, fewer where it ends sooner; null where the file cannot be read. */
function readRange(file, start, end) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(end - start);
    let read = 0;
    while (read < buffer.length) {
      const got = fs.readSync(fd, buffer, read, buffer.length - read, start + read);
      if (got === 0) break;
      read += got;
    }
    return buffer.subarray(0, read);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

export default function jsonLines(file) {
  let stat;
  try {
    stat = fs.statSync(file, { bigint: true });
  } catch {
    held.delete(file);
    return [];
  }
  const size = Number(stat.size);
  const was = held.get(file);
  const same = was && was.ino === stat.ino && was.birth === stat.birthtimeNs;
  if (same && was.size === size && was.mtime === stat.mtimeNs) return [...was.entries, was.tail];

  // Grown in place: only the bytes past the last line end are new. Anything else is read whole.
  const grown = same && size > was.size;
  const start = grown ? was.ended : 0;
  const bytes = readRange(file, start, size);
  if (bytes === null) {
    held.delete(file);
    return [];
  }
  // Split at the last line end in bytes, so a character the writer has half written stays in the tail.
  const cut = bytes.lastIndexOf(0x0a) + 1;
  const entries = grown ? was.entries : [];
  if (cut > 0) for (const line of bytes.subarray(0, cut - 1).toString('utf8').split('\n')) entries.push(entryOf(line));
  const tail = entryOf(bytes.subarray(cut).toString('utf8'));
  held.set(file, { ino: stat.ino, birth: stat.birthtimeNs, size: start + bytes.length, mtime: stat.mtimeNs, ended: start + cut, entries, tail });
  return [...entries, tail];
}
