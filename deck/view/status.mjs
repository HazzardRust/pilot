/**
 * The Status panel as data (rune-deck-ui S12): the chosen held ticket's slice rows, as the HTML table
 * (`renderRunStatus`, `deck/ui/render-strip.mjs`) draws them, and the selector over the held lanes'
 * tickets (`renderStatusSelector`, `deck/ui/render-rail.mjs`). The choice is the address's `ticket` and
 * only picks among the held lanes, else the default (three-lanes L8): an id naming none is never echoed.
 */
import { ageOf, detailOf, factLines, runState } from '../run-state.mjs';
import { yoursFor, yoursIndex } from '../status.mjs';
import { landingFor, tabFor, tabsOf } from '../tabs.mjs';
import { URL_IN_TEXT } from '../ui/markdown.mjs';
import { heldTicketsOf } from '../ui/render-rail.mjs';

const hasTable = (record) => Array.isArray(record?.slices) && record.slices.length > 0;

/**
 * `query` is `{ run, ticket }`. The overview (no run named and no landing tab, or an empty run) draws no single table and no selector
 * (A6), but one `{ tab, tickets, rows }` group per tab that has anything to show, in the strip's order, each its
 * default lane's rows, as `renderStrips` draws its sections (S22). A run naming no tab has nothing. A row's `detail` and a
 * table's `facts` are what the tools recorded, aged at `now` (run-facts S2): they stand still until the next view.
 */
export function statusView(reads, query = {}, now = Date.now()) {
  // `held: true`, on the table or a group, is a held ticket with no record (rune-panes S2, spec 1c).
  const { run = null, ticket: asked = null } = query;
  const tabs = tabsOf(reads.runs, reads.items, reads.agents, reads.added, reads.lanes);
  const tab = run === null ? landingFor(tabs) : tabFor(tabs, run);
  if (tab) return tableOf(tab, reads.items, asked, now);
  // An empty `run` is the page's `/?run=`, the overview; only a run naming no tab has nothing.
  if (run !== null && run !== '') return { tickets: [], rows: [] };
  // A tab with a held ticket but no record still has a section on the page ("no parts table yet").
  const groups = tabs
    .map((each) => ({ each, table: tableOf(each, reads.items, null, now) }))
    .filter(({ each, table }) => table.rows.length > 0 || heldTicketsOf(each, reads.items).length > 0)
    .map(({ each, table }) => ({ tab: each.name, ...table, tickets: [] }));
  return { tickets: [], rows: [], groups };
}

/** A stamp as the hour and minute on this machine's clock, `09:05`; '' for one that is no date. */
function clock(stamp) {
  const at = new Date(stamp ?? '');
  if (Number.isNaN(at.getTime())) return '';
  return [at.getHours(), at.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
}

/**
 * The URLs the page's `renderState` links in a State cell, as `{ start, end }` UTF-8 byte offsets into it, the
 * window's string indices (rune-panes L7): the page's own `URL_IN_TEXT`
 * (`deck/ui/markdown.mjs`), so the window has no copy of the rule.
 */
function linksIn(state) {
  return [...state.matchAll(URL_IN_TEXT)].map(({ index, 0: url }) => {
    const start = Buffer.byteLength(state.slice(0, index));
    return { start, end: start + Buffer.byteLength(url) };
  });
}

/** One tab's table: the chosen held lane's record (`asked` only picks among them), and its selector. */
function tableOf(tab, items, asked, now) {
  const held = heldTicketsOf(tab, items);
  const chosen = (held.find((lane) => lane.ticket.id === asked) ?? held[0])?.ticket;
  // A held ticket with no record has no rows; with no held lane, the newest run that posted a table.
  const record = chosen && (tab.records ?? []).findLast((each) => each?.ticket === chosen.id && hasTable(each));
  const run = chosen ? null : tab.runs.filter(hasTable).at(-1);
  const slices = (record || run)?.slices ?? [];
  const yours = yoursIndex(items.filter((item) => tab.open.includes(item)));
  const facts = runState(record || run, { heardAt: tab.heardAt });
  const words = { age: (at) => ageOf(at, now) };
  const rows = slices.map((row, n) => {
    const item = yoursFor({ repo: tab.repo }, row, yours);
    const state = String(row.state ?? '');
    const links = linksIn(state);
    const detail = detailOf(facts.parts[n], words);
    return {
      slice: row.slice,
      state,
      ...(links.length > 0 && { links }),
      ...(detail && { detail }),
      ...(row.branch && { branch: row.branch }),
      ...(row.pr && { pr: row.pr }),
      // The page's Yours cell: the thread's title, its kind on hover (`renderYours`).
      ...(item && { href: `/thread/${encodeURIComponent(item.id)}`, yours: item.title, kind: item.kind }),
      after: row.after == null ? [] : [].concat(row.after),
    };
  });
  const tickets =
    held.length < 2
      ? []
      : held.map(({ stage, ticket }) => ({ id: ticket.id, name: ticket.title, lane: stage, chosen: ticket.id === chosen.id }));
  // A held ticket with no record: the page's "no parts table yet" (`renderStrips`), drawn by the window off `held`.
  if (rows.length === 0) return { tickets, rows, ...(chosen && !record && { held: true }) };
  // The heading `renderStrips` gives the table and its graph: the table's own feature, else the tab's name,
  // and when the newest run started (QA F1).
  const heading = (record ?? run).feature || tab.name;
  const started = clock(record ? (tab.runs.at(-1)?.startedAt ?? record.updatedAt) : run.startedAt);
  const under = factLines(facts, words);
  return { tickets, rows, heading, started, ...(under.length > 0 && { facts: under }) };
}

export default ({ reads, query }) => statusView(reads, query);
