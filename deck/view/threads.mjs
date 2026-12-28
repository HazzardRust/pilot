/**
 * Every open thread ahead of a press (rune-memory L2-L5): `screen=threads` answers one part of a load, the `thread`
 * and `reply` regions of each thread that changed since the window's mark. A part does the set-up its read needs, then
 * works on threads for `budgetMs`, at least one, so a press on the one worker goes between two parts. The set-up stays
 * off that clock: on a busy machine it would use it up. There it takes about 50 ms, so 10 ms of threads keeps nearly
 * every part within 100 ms (spec 10) and a load well within 1.5 s (spec 3). It reads only: no notice is cleared here.
 *
 * The mark is this worker's own count, since names and lanes change with no store write (L4). Each load begun counts
 * on, and a thread found changed is stamped with the count its load began at, so a window gets the threads stamped
 * after its own mark. A part that does not carry on from the newest load, as when two windows load at once, counts on
 * too: what it finds may be news to a load that passed that thread already, so its stamp must be past every mark given.
 *
 * A reply moves its thread to the front of its deck's walk, which moves the arrows of the others, so a thread's `nav`
 * is stamped apart from its words: where only the arrows moved, only they are sent.
 */
import { createHash, randomBytes } from 'node:crypto';

import { isOpen } from '../items.mjs';
import { openWalkIn } from './derived.mjs';
import { replyView } from './reply.mjs';
import { threadView } from './thread.mjs';

const EPOCH = randomBytes(6).toString('hex');
/** Each open thread's words and arrows as last seen: `{ hash, at }` each, `at` the count it was last found changed under. */
const words = new Map();
const arrows = new Map();
let count = 0;
/** Where the newest load goes on, and the mark its window came with. */
let load = { since: '', next: null };

/** A mark as its count; an unknown one, another worker's or none, is 0, before every stamp. */
const countOf = (mark) => (mark.startsWith(`${EPOCH}.`) ? Number.parseInt(mark.slice(EPOCH.length + 1), 10) || 0 : 0);

/** Whether `value` changed since the count `had`, by what `seen` holds of `id`; a change found now is stamped now. */
function isNews(seen, id, value, had) {
  const hash = createHash('sha1').update(JSON.stringify(value)).digest('base64');
  if (seen.get(id)?.hash !== hash) seen.set(id, { hash, at: count });
  return seen.get(id).at > had;
}

/**
 * One `Part`: `{ mark, next, open, threads, navs }`. `from` is a place in the deck's whole list, where a close moves nothing.
 * A window keeps the mark of its load's first part; `open`, every open id, is on the last part alone.
 */
export function threadsAhead(reads, { since = '', from = 0 }, budgetMs = 10) {
  const start = Math.max(Number.parseInt(from, 10) || 0, 0);
  if (start === 0 || load.next !== start || load.since !== since) count += 1;
  const had = countOf(since);
  openWalkIn(reads, null); // the set-up: the tabs and every deck's walk
  const until = performance.now() + budgetMs;
  const threads = {};
  const navs = {};
  let at = start;
  for (let built = 0; at < reads.items.length && (built === 0 || performance.now() < until); at += 1) {
    const item = reads.items[at];
    if (!isOpen(item)) continue;
    built += 1;
    const { nav, ...thread } = threadView(reads, { id: item.id });
    const reply = replyView(reads, { id: item.id });
    // Both are asked every time: a stamp missed here would be missed for every other window.
    const moved = isNews(arrows, item.id, nav, had);
    if (isNews(words, item.id, { thread, reply }, had)) threads[item.id] = { thread: { ...thread, nav }, reply };
    else if (moved) navs[item.id] = nav;
  }
  const next = at < reads.items.length ? at : null;
  load = { since, next };
  const mark = `${EPOCH}.${count}`;
  if (next !== null) return { mark, next, threads, navs };
  const open = reads.items.filter(isOpen).map((item) => item.id);
  const still = new Set(open);
  for (const seen of [words, arrows]) for (const id of seen.keys()) if (!still.has(id)) seen.delete(id);
  return { mark, next, open, threads, navs };
}
