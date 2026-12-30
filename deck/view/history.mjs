/** The history region (S18, L2): settled threads by day under Everything, and the items screen: the page's own order. */
import { isOpen, newestSaidFirst } from '../items.mjs';
import { liveRuns } from '../runs.mjs';
import { queueOf } from '../status.mjs';
import { landingFor, tabFor } from '../tabs.mjs';
import { DISMISS_RUN, hrefFor, runCount } from '../ui/render-cards.mjs';
import { dayKey, daySections } from '../ui/render-pages.mjs';
import { tabsIn } from './derived.mjs';
import { cardOf } from './queue.mjs';

/** A day's heading as the page's own clock names it (`js/time.mjs` `nameTheDay`): Today, Yesterday, else its date. */
function dayName(key, label, now) {
  const at = new Date(now);
  if (key === dayKey(at)) return 'Today';
  return key === dayKey(new Date(at.getFullYear(), at.getMonth(), at.getDate() - 1)) ? 'Yesterday' : label;
}

/**
 * `query` is `{ run, all, screen }`. Home: with `all`, the scope's settled cards in `daySections`' sections, today open
 * (nothing is shipped without it). `items`: one section of every item, with no heading, the open queue then the rest newest first, and
 * the live runs, with the page's `words` for their count and for the dismiss each offers.
 */
export function historyView(reads, query = {}, now = Date.now()) {
  const { run = null, all = false, screen = 'home' } = query;
  const { items } = reads;
  if (screen === 'items') {
    const queue = queueOf(items);
    const ordered = [...queue, ...items.filter((item) => !queue.includes(item)).sort(newestSaidFirst)];
    const cards = ordered.map((item) => cardOf(item, { items, lanes: reads.lanes, tab: null, back: '/items', all: false }));
    const runs = liveRuns(reads.runs).map(({ id, name, repo, startedAt }) => ({ id, name, repo, startedAt }));
    return { days: cards.length ? [{ key: 'items', heading: '', open: true, cards }] : [], runs, words: { count: runCount(runs.length), ...DISMISS_RUN } };
  }
  // Settled cards are the home page's under Everything; the thread page lists none.
  if (!all || screen !== 'home') return { days: [] };
  const tabs = tabsIn(reads);
  const tab = run === null ? landingFor(tabs) : tabFor(tabs, run);
  const back = hrefFor(tab, all);
  const done = items.filter((item) => !isOpen(item) && (tab === null || tabFor(tabs, item.repo) === tab));
  const days = daySections(done, now).map(({ key, label, open, items: each }) => ({
    key, heading: dayName(key, label, now), open,
    cards: each.map((item) => cardOf(item, { items, lanes: reads.lanes, tab: tab ? null : tabFor(tabs, item.repo), back, all })),
  }));
  return { days };
}

export default ({ reads, query }) => historyView(reads, query);
