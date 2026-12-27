/**
 * A row's detail (archive-page spec 2, 6, 7; L3, A3): the join of an archived item, its thread, its signed plan
 * and its closing report, read off the store files as `archiveSource` holds them. It never calls `readDeck` or a
 * store writer, so opening a detail changes no stored byte and clears no notice. Every string passes `withheld`.
 */

import { archiveSource } from './archive-cache.mjs';
import { localStamp } from './archive-time.mjs';
import { shownRow, withheld } from './archive-withheld.mjs';
import { KIND_REPORT, messagesOf } from './items.mjs';
import { storeDir } from './store-dir.mjs';
import { plainTitled, titled } from './view/thread.mjs';
import { partsWords } from '../scripts/plan-size.mjs';

const who = (message) => (message?.from === 'user' ? 'you' : message?.author ?? message?.from ?? 'pilot');

/** The plan's references as named fields, each only where the plan carries it; the gate1 read as its title. */
function planFields(plan, items) {
  if (plan === null || typeof plan !== 'object') return null;
  const named = [
    ['Artefact', plan.artefact],
    ['Version', typeof plan.planVersion === 'string' ? plan.planVersion.slice(0, 7) : undefined],
    ['Branch', plan.branch],
    ['Commit', plan.sha],
    ['Parts', Number.isInteger(plan.sliceCount) ? partsWords(plan) : undefined],
    ['Gate 1', typeof plan.gate1 === 'string' ? plainTitled(plan.gate1, items) : undefined],
  ];
  const fields = named
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([label, value]) => ({ label, value: withheld(String(value)) }));
  return fields.length > 0 ? fields : null;
}

/**
 * The archive row with this id joined to its item's replies, plan and closing report; null for an id that is no
 * archive row. It reads the one row out of `archiveSource` and scans that row's strings and its replies' alone, never
 * every row (archive-speed S4); the live copy of an item comes first there, where a failed archive pass left both.
 */
export function archiveDetail(id, dir = storeDir()) {
  const { byId, items } = archiveSource(dir);
  const found = byId.get(id);
  if (!found) return null;
  const row = shownRow(found);
  const item = items.find((each) => each?.id === id);
  const report = items.find((each) => each?.kind === KIND_REPORT && each.ticket === id);
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    fields: row.fields,
    replies: messagesOf(item).map((message) => ({
      who: withheld(String(who(message))),
      at: localStamp(message?.repliedAt),
      body: withheld(titled(message?.text, items)),
    })),
    plan: planFields(item?.plan ?? null, items),
    report: report ? { title: withheld(plainTitled(report.title, items)), body: withheld(titled(report.body, items)) } : null,
  };
}
