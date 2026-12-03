/**
 * The stopper kinds (stoppers-recount L3, A2): each kind turns the sources into events, one event time apiece,
 * and `ledgerRows` filters them on `from <= at <= to`, sums their minutes, merges their spans per ticket and
 * counts the last 24 h. A kind reads only numbers off an item; no item text leaves this module.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** `value` as epoch ms, or null where it is not a parseable time. */
const ms = (value) => {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : null;
};

/**
 * C1: a blocking question waits from `postedAt` to the user's first reply, its event time (L3); replies are
 * stored in the order they came, and a reply stamped before its post (a skewed or hand-edited store) is skipped.
 */
const C1 = {
  id: 'C1',
  label: 'blocking question waits for the user',
  events({ items }) {
    return items.flatMap((item) => {
      if (item?.kind !== 'question' || !item.blocking) return [];
      const reply = (Array.isArray(item.replies) ? item.replies : []).find((r) => r?.from === 'user');
      const at = ms(reply?.repliedAt);
      const posted = ms(item.postedAt);
      if (at === null || posted === null || at < posted) return [];
      return [{ at, minutes: (at - posted) / MINUTE, key: typeof item.ticket === 'string' ? item.ticket : item.id, span: [posted, at] }];
    });
  },
};

export const KINDS = [C1];

/** Minutes covered by `spans`, overlaps merged. */
function covered(spans) {
  let total = 0;
  let end = -Infinity;
  for (const [start, stop] of [...spans].sort((a, b) => a[0] - b[0])) {
    if (stop <= end) continue;
    total += stop - Math.max(start, end);
    end = stop;
  }
  return total / MINUTE;
}

/** Union minutes: every event's span merged per key; null where an event carries no span or key. */
function unionMinutes(events) {
  if (events.some((event) => !event.span || event.key === undefined)) return null;
  const byKey = Map.groupBy(events, (event) => event.key);
  let total = 0;
  for (const group of byKey.values()) total += covered(group.map((event) => event.span));
  return Math.round(total);
}

/** One row per kind: count, minutes, union and last-24h of the events with `from <= at <= to`. */
export function ledgerRows(sources, window) {
  return KINDS.map((kind) => {
    const got = kind.events(sources, window);
    if (!Array.isArray(got)) return { id: kind.id, label: kind.label, count: null, minutes: null, union: null, last24: null, missing: got.missing };
    const events = got.filter((event) => event.at >= window.from && event.at <= window.to);
    return {
      id: kind.id,
      label: kind.label,
      count: events.length,
      minutes: Math.round(events.reduce((sum, event) => sum + event.minutes, 0)),
      union: unionMinutes(events),
      last24: events.filter((event) => event.at > window.to - DAY).length,
    };
  });
}
