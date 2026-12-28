/**
 * What the regions of one view share (rune-memory L6): the tabs, and each deck's open walk, worked out once per
 * `reads` and gone with it. Held against the read and never against the last arguments, so two reads never mix.
 */
import { tabFor, tabsOf } from '../tabs.mjs';
import { openWalk } from '../ui/render-pages.mjs';

const tabsHeld = new WeakMap();
const walksHeld = new WeakMap();

/** The tab strip of this read, `tabsOf`'s own answer; every caller gets the same objects and changes none. */
export function tabsIn(reads) {
  if (!tabsHeld.has(reads)) tabsHeld.set(reads, tabsOf(reads.runs, reads.items, reads.agents, reads.added, reads.lanes));
  return tabsHeld.get(reads);
}

/** The open threads of `tab`, one of `tabsIn(reads)` or null for those of no deck, in the order its arrows walk; every deck's is worked out in the first ask. */
export function openWalkIn(reads, tab) {
  if (!walksHeld.has(reads)) {
    const byTab = Map.groupBy(openWalk(reads.items), (item) => tabFor(tabsIn(reads), item.repo));
    walksHeld.set(reads, byTab);
  }
  return walksHeld.get(reads).get(tab) ?? [];
}
