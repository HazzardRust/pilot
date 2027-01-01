/**
 * The deck's view (rune-deck-ui L2, L5): one object per region of a screen, computed from one
 * `readDeck()` by the derivations the HTML deck already uses, with every display string resolved
 * here so the Rune deck draws a new kind with no Rust change (spec 11). It reads no file but the
 * status line's usage state, in `usage.mjs`, the hand-off trace, in `handoff-rate.mjs`, which is
 * read again only when its files change (handoff-rate L6), and the month files for an archived thread.
 */
import { itemNamed } from '../item-index.mjs';
import { archivedItem } from '../store.mjs';
import { landingFor, tabFor } from '../tabs.mjs';
import agents from './agents.mjs';
import archive from './archive.mjs';
import archiveDetail from './archive-detail.mjs';
import chat from './chat.mjs';
import { tabsIn } from './derived.mjs';
import graph from './graph.mjs';
import handoffRate from './handoff-rate.mjs';
import history from './history.mjs';
import notifications from './notifications.mjs';
import queue from './queue.mjs';
import reply from './reply.mjs';
import reports from './reports.mjs';
import status from './status.mjs';
import strip from './strip.mjs';
import tabs from './tabs.mjs';
import thread from './thread.mjs';
import { threadsAhead } from './threads.mjs';
import tickets from './tickets.mjs';
import usage from './usage.mjs';

/** Every region by name, one module each (L5), so a region slice owns its own file. */
export const REGIONS = { agents, archive, archiveDetail, chat, graph, handoffRate, history, notifications, queue, reply, reports, status, strip, tabs, thread, tickets, usage };

/** The regions the page draws in its panels. On a thread they are the thread's own deck's, whatever deck it was opened from. */
const PANELS = new Set(['agents', 'chat', 'graph', 'reports', 'status', 'tickets']);

/** `query` with the open thread's deck for its `run`, as the page's thread screen picks its panels' tab; as asked on any other screen, or a thread of no deck. */
function onOwnDeck(reads, tabs, query) {
  const open = query.screen === 'thread' && query.id ? itemNamed(reads.items, query.id) ?? archivedItem(query.id) : null;
  const own = open && tabFor(tabs, open.repo);
  return own ? { ...query, run: own.repo } : query;
}

export const SCREENS = new Set(['home', 'thread', 'items', 'archive', 'threads']);

/** `query` is `{ screen, run, all, ticket, id, archive }`, each as the URL gave it (`archive` every param); null for the overview.
 * `threads` is no screen but one part of the open threads a window loads ahead (rune-memory L2), and answers a `Part`. */
export function viewOf(reads, query) {
  const { screen, run = null, all = false } = query;
  if (screen === 'threads') return threadsAhead(reads, query.archive ?? {});
  const theTabs = tabsIn(reads);
  const tab = run === null ? landingFor(theTabs) : tabFor(theTabs, run);
  const scope = { reads, query, tabs: theTabs, tab, all };
  const own = { ...scope, query: onOwnDeck(reads, theTabs, query) };
  const regions = Object.fromEntries(Object.entries(REGIONS).map(([name, region]) => [name, region(PANELS.has(name) ? own : scope)]));
  return { screen, seq: reads.seq, regions };
}
