/**
 * The header's usage line as data (rune-deck-ui S16): the segments the page's header draws
 * (`renderUsage`, `deck/ui/render-rail.mjs`), as `/api/usage` answers them (`readUsage`,
 * `deck/usage.mjs`), the one path to a number (D16). `ctx` is the chosen deck's and has no segment
 * on the overview; a figure the deck could not get is a segment with a null `pct`, drawn "unknown".
 *
 * The one region that reads a file: the state file is the status line's, not the store's, so it is
 * in no `readDeck()`. It is read fresh per view, and the Rune deck reads the view again every 30 s.
 */
import { archivedItem } from '../store.mjs';
import { landingFor, tabFor } from '../tabs.mjs';
import { readUsage } from '../usage.mjs';
import { tabsIn } from './derived.mjs';

/**
 * `query` is as the address gave it: a null `run` is the overview, or the one live tab. A thread's line is its own
 * deck's, not the deck it was opened from, as `tabsRegion` chooses the tab.
 */
export function usageView(reads, query = {}) {
  const { run = null } = query;
  const tabs = tabsIn(reads);
  const open = query.screen === 'thread' && query.id ? reads.items.find((item) => item.id === query.id) ?? archivedItem(query.id) : undefined;
  const tab = (open && tabFor(tabs, open.repo)) || (run === null ? landingFor(tabs) : tabFor(tabs, run));
  return readUsage(tab?.repo ?? null);
}

export default ({ reads, query }) => usageView(reads, query);
