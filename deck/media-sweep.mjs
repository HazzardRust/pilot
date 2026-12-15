/**
 * The media sweep (deck-media spec 8, 12; L5, A3, A4, E7, E19, E20): one level-triggered pass over `<store>/media/`, run in
 * the archive pass before a closed item leaves `deck.json`, so a crash mid-sweep heals on the next pass.
 *
 * - An owner closed (its ticket, or an item with no ticket): the files shown on its gate2, in the body or a reply, are kept
 *   and the rest deleted. `kept.json` { closedAt, kept } is written first, so a later pass keeps the same set even after
 *   the gate2 has left `deck.json`; it never reads a month archive.
 * - `kept.json` past 90 days: the owner's folder goes.
 * - An owner open: a file no live item shows, untouched for 24 h, goes. A `.part` from before this process started, or
 *   untouched for 24 h, goes.
 * - A file the OS refuses to delete (EBUSY, EPERM, EACCES) is `skipped` and tried on the next pass.
 *
 * Each sidecar `<med_id>.json` goes with its file; one with no file is an unsent upload's. Only names in the layout are
 * ever deleted, each a plain file under `<dir>/media/<owner>/`; a folder whose owner is unknown and has no `kept.json`
 * is left as it is.
 */

import fs from 'node:fs';
import path from 'node:path';

import { atomicWriteFileSync } from '../hooks/lib/atomic-write.js';
import { gate2Files } from './closing-report.mjs';
import { KIND_GATE2, isOpen } from './items.mjs';
import { parseMediaUrl } from './media-store.mjs';
import { storeDir } from './store-dir.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_DAYS = 90;
const OWNER = /^itm_[0-9a-f]{12}$/;
const UNIT = /^(med_[0-9a-f]{12})\.([a-z0-9]{1,5})$/;
const KEPT = 'kept.json';
const HELD = new Set(['EBUSY', 'EPERM', 'EACCES']);
const STARTED = performance.timeOrigin;

/** The media ids the items show, as `<owner>/<med_id>`: the files on each post and reply, as `gate2Files` reads a gate2's. */
const shownBy = (items) => new Set(items.flatMap((item) => gate2Files(item).map((file) => parseMediaUrl(file.url)).map(({ owner, id }) => `${owner}/${id}`)));

/** The plain files of one owner folder in the layout, grouped by media id: `{ names, newest, parts }`. */
function unitsIn(folder) {
  const units = new Map();
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const match = UNIT.exec(entry.name);
    if (!match || !entry.isFile()) continue;
    let mtimeMs;
    try {
      ({ mtimeMs } = fs.statSync(path.join(folder, entry.name)));
    } catch (err) {
      if (err.code === 'ENOENT') continue; // renamed or deleted since the listing: an upload committing its `.part`
      throw err;
    }
    const unit = units.get(match[1]) ?? { names: [], newest: 0, parts: [] };
    (match[2] === 'part' ? unit.parts : unit.names).push({ name: entry.name, mtimeMs });
    unit.newest = Math.max(unit.newest, mtimeMs);
    units.set(match[1], unit);
  }
  return units;
}

/** `kept.json` as written, `null` when there is none; throws on one that does not parse, so its folder is left alone. */
function readKept(folder) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(folder, KEPT), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  const kept = JSON.parse(raw);
  if (!Number.isFinite(Date.parse(kept?.closedAt)) || !Array.isArray(kept?.kept)) throw new Error(`${folder}${path.sep}${KEPT} is not a kept list`);
  return kept;
}

/** Sweep `<dir>/media/` against the live `items` at `now` (ms). Never reads a month archive. */
export function sweepMedia(items, now, dir = storeDir()) {
  const result = { deleted: [], kept: [], skipped: [] };
  const root = path.join(dir, 'media');
  let owners;
  try {
    if (!fs.lstatSync(root).isDirectory()) return result;
    owners = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && OWNER.test(entry.name)).map((entry) => entry.name);
  } catch (err) {
    if (err.code === 'ENOENT') return result;
    throw err;
  }
  const live = Array.isArray(items) ? items : [];
  const shown = shownBy(live);
  const byId = new Map(live.map((item) => [item?.id, item]));

  for (const owner of owners) {
    const folder = path.join(root, owner);
    const remove = (name) => {
      try {
        fs.unlinkSync(path.join(folder, name));
        result.deleted.push(`${owner}/${name}`);
      } catch (err) {
        if (err.code === 'ENOENT') return;
        if (!HELD.has(err.code)) throw err;
        result.skipped.push(`${owner}/${name}`);
      }
    };
    const item = byId.get(owner);
    let kept;
    try {
      kept = readKept(folder);
    } catch (err) {
      console.error(`[deck] media of ${owner} left as it is: ${err.message}`);
      continue;
    }
    const units = unitsIn(folder);
    const held = result.skipped.length;
    // A `.part` is an upload in flight only if this process could be writing it (E7).
    for (const { parts } of units.values()) {
      for (const part of parts) if (part.mtimeMs < STARTED || now - part.mtimeMs > DAY_MS) remove(part.name);
    }

    if (item && isOpen(item)) {
      if (kept) remove(KEPT); // reopened: its media is live again
      for (const [id, unit] of units) {
        const names = unit.names.map((one) => one.name);
        if (shown.has(`${owner}/${id}`) || now - unit.newest <= DAY_MS) result.kept.push(...names.map((name) => `${owner}/${name}`));
        else names.forEach(remove);
      }
      continue;
    }
    if (!kept && !item) continue; // an owner this pass cannot judge: left until it can

    const closedAt = item && Number.isFinite(Date.parse(item.resolvedAt)) ? new Date(Date.parse(item.resolvedAt)).toISOString() : kept?.closedAt;
    // First pass after a close, or a close after a reopen the sweep never saw: the set is the gate2s' now, plus what was kept.
    if (item && (!kept || kept.closedAt !== closedAt)) {
      const gates = live.filter((one) => one?.kind === KIND_GATE2 && one?.ticket === owner);
      const keep = gates.flatMap(gate2Files).map((file) => parseMediaUrl(file.url)).filter((at) => at.owner === owner).map((at) => at.id);
      kept = { closedAt: closedAt ?? new Date(now).toISOString(), kept: [...new Set([...(kept?.kept ?? []), ...keep])] };
      atomicWriteFileSync(path.join(folder, KEPT), `${JSON.stringify(kept)}\n`); // before any delete, so the set outlives the gate2
    }

    const expired = now - Date.parse(kept.closedAt) > KEPT_DAYS * DAY_MS;
    const keep = new Set(expired ? [] : kept.kept);
    for (const [id, unit] of units) {
      const names = unit.names.map((one) => one.name);
      if (keep.has(id)) result.kept.push(...names.map((name) => `${owner}/${name}`));
      else names.forEach(remove);
    }
    // `kept.json` goes last, and only once every file has, so a held file is still judged by it on the next pass (E20).
    if (!expired || result.skipped.length > held) continue;
    remove(KEPT);
    try {
      fs.rmdirSync(folder);
    } catch (err) {
      if (err.code !== 'ENOTEMPTY' && err.code !== 'ENOENT' && !HELD.has(err.code)) throw err; // a file not in the layout stays, and so does its folder
    }
  }
  return result;
}
