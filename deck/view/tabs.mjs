/**
 * The tab strip as data: Overview, then one entry per tab, counted and labelled as the HTML strip
 * (`renderStrip`, `deck/ui/render-strip.mjs`) counts and labels them. Nothing is derived here that
 * `tabsOf`, `shownOf` and `foldedOf` do not already decide.
 */
import { queueOf } from '../status.mjs';
import { archivedItem } from '../store.mjs';
import { tabFor } from '../tabs.mjs';
import { hrefFor } from '../ui/render-cards.mjs';

export default function tabsRegion({ reads, query = {}, tabs, tab: asked, all }) {
  // On a thread the chosen tab is the thread's own deck, as its nav's code is (`threadView`), not the
  // deck it was opened from (QA-L4); a thread of no deck leaves the tab the window asked for.
  const open = query.screen === 'thread' && query.id ? reads.items.find((item) => item.id === query.id) ?? archivedItem(query.id) : undefined;
  const tab = (open && tabFor(tabs, open.repo)) || asked;
  const overview = {
    code: 'Overview',
    name: 'Overview',
    href: hrefFor(null, all),
    count: queueOf(reads.items).length,
    ended: false,
    unacknowledged: false,
    selected: tab === null,
  };
  const each = tabs.map((one) => ({
    // The name again: an older Rune window requires the field here, and today's reads the queue's, the strip's and
    // the thread's `code` as the deck's only name.
    code: one.name,
    name: one.name,
    href: hrefFor(one, all),
    // The address a press asks for (`?run=`), as `hrefFor` spells it; the overview has none.
    repo: one.repo,
    count: one.open.length,
    ended: one.ended,
    unacknowledged: one.unacknowledged,
    selected: one === tab,
  }));
  return { tabs: [overview, ...each] };
}
