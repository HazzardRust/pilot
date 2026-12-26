/**
 * The co-pilot's scheduler (co-pilot-successor spec 6, 7, 8; L8, L9, L12), pure: which slices of a run's record the
 * graph lets start now, and from which tip. It reads the rows the graph draws, with the graph's own reading
 * of `after` (`blockersOf`, an entry by full name else by `S<n>`) and of a state (`phaseOf`), so the order
 * the co-pilot follows, the picture the user watches and what a waiting part says it waits for cannot disagree.
 */
import { blockersOf, identifierOf, phaseOf, resolverOf } from './status.mjs';

/** A planned row: its state says so, or it has none yet. */
export const isPlanned = (row) => !row.state || phaseOf(row.state) === 'planned';

/** A blocker whose branch is pushed (`draft` in an older record), which a single-blocker slice may branch from (L12). */
const isPushed = (row) => /^(?:pushed|draft)\b/i.test(row.state) && Boolean(row.branch);

/**
 * The slices that may start now, at most `slots`, each `{ slice, from }`: `from` is `'feat'` (the
 * `feat/<slug>` tip) when every blocker is done, or the one blocker's branch when that blocker is pushed
 * (the pipeline, L12); a join waits for all its blockers done. Never row order: a slice's `S<n>` number,
 * then its name. The rows are as `deck_status` stored them, so every `after` names one row, once, and no
 * chain closes on itself (`requireGraph`).
 */
export function startable(rows, slots) {
  const resolve = resolverOf(rows);
  const number = (row) => Number(identifierOf(row.slice)?.slice(1) ?? Infinity);

  const starts = rows.flatMap((row) => {
    if (!isPlanned(row)) return [];
    const before = blockersOf(row).map(resolve);
    if (before.every((from) => phaseOf(from.state) === 'done')) return [{ row, from: 'feat' }];
    if (before.length === 1 && isPushed(before[0])) return [{ row, from: before[0].branch }];
    return [];
  });
  // Two rows without a number subtract to NaN, which is falsy, so their names decide.
  starts.sort((a, b) => number(a.row) - number(b.row) || a.row.slice.localeCompare(b.row.slice));
  return starts.slice(0, Math.max(0, slots)).map(({ row, from }) => ({ slice: row.slice, from }));
}
