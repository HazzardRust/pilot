/**
 * The tab strip as data: Overview, then one entry per tab, counted and labelled as the HTML strip
 * (`renderStrip`, `deck/ui/render-strip.mjs`) counts and labels them. Nothing is derived here that
 * `tabsOf`, `shownOf`, `foldedOf` and `tabCode` do not already decide.
 */
import { foldedOf, queueOf, shownOf } from '../status.mjs';
import { tabFor } from '../tabs.mjs';
import { hrefFor } from '../ui/render-cards.mjs';
import { tabCode } from '../ui/render-strip.mjs';

export default function tabsRegion({ reads, query = {}, tabs, tab: asked, all }) {
  // On a thread the chosen tab is the thread's own deck, as its nav's code is (`threadView`), not the
  // deck it was opened from (QA-L4); a thread of no deck leaves the tab the window asked for.
  const open = query.screen === 'thread' && query.id ? reads.items.find((item) => item.id === query.id) : undefined;
  const tab = (open && tabFor(tabs, open.repo)) || asked;
  // Cards and fold alike, as the HTML strip counts the whole queue (rune-read-receipts spec 17).
  const counted = (queue) => shownOf(queue, reads.items).length + foldedOf(queue, reads.items).length;
  const overview = {
    code: 'Overview',
    name: 'Overview',
    href: hrefFor(null, all),
    count: counted(queueOf(reads.items)),
    ended: false,
    unacknowledged: false,
    selected: tab === null,
  };
  const each = tabs.map((one) => ({
    code: tabCode(one),
    name: one.name,
    href: hrefFor(one, all),
    // The address a press asks for (`?run=`), as `hrefFor` spells it; the overview has none.
    repo: one.repo,
    count: counted(one.open),
    ended: one.ended,
    unacknowledged: one.unacknowledged,
    selected: one === tab,
  }));
  return { tabs: [overview, ...each] };
}
