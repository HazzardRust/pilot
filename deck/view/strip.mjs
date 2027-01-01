/**
 * The right strip as data (rune-deck-ui S17): the Open/All toggle, Create with the overview's choice of
 * known decks, Start or Resume and Close on an ended tab, Weekly alerts, the deck's pause, each drawn exactly where
 * `renderEverything` (`deck/ui/render-strip.mjs`) draws it. The tab's repository is the one every press
 * posts; a refused Start's reason is said only where the page says it, beside a Start.
 */
import { isWindows } from '../../hooks/lib/platform.js';
import { CHECKOUT, ROOT } from '../health.mjs';
import { deckChoices, landingFor, tabFor } from '../tabs.mjs';
import { tabsIn } from './derived.mjs';

/** `query` is `{ run, all, sessionRefused }`; no tab is the overview, where Create asks which deck. */
export function stripView(reads, query = {}) {
  const { run = null, all = false, sessionRefused = null } = query;
  const tabs = tabsIn(reads);
  const tab = run === null ? landingFor(tabs) : tabFor(tabs, run);
  // `readAlertSwitch` always answers a boolean; anything else reads as the page's button does, off.
  const weekly = reads.alerts?.weekly === true;
  const pause = reads.pause ? { at: reads.pause.at } : null;
  const view = { all: all === true, create: {}, close: Boolean(tab?.ended), alerts: { weekly }, pause };
  if (!tab) {
    view.create.repos = deckChoices(tabs, reads.numbers ?? {});
    return view;
  }
  view.tab = { repo: tab.repo, code: tab.name };
  if (tab.ended && isWindows()) {
    view.start = tab.holding ? 'resume' : 'start';
    if (typeof sessionRefused === 'string' && sessionRefused) view.sessionRefused = sessionRefused;
  }
  return view;
}

/** `checkout` is the folder this deck serves from when that is a checkout, which the page's banner names (`deck/ui/js/deck.mjs`). */
export default ({ reads, query }) => ({ ...stripView(reads, query), ...(CHECKOUT && { checkout: ROOT }) });
