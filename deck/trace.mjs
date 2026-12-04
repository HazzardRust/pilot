/**
 * `pilot trace <itm_id>`: one hand-off's trace rows in time order, then what it waits on
 * (crew-handoff-trace spec 1, 2, 10). It reads `~/.claude/pilot/handoff-trace.jsonl` and its `.old`
 * (A1), never the deck, so a trace still reads when the deck is down.
 */
import fs from 'node:fs';

import { REASON, traceFile } from '../hooks/lib/wrapper-log.js';

/** A turn end that declined to clear a posted hand-off (handoff-trace L3): it carries a reason and moves no step. */
const HELD = 'held';

/** The step order of each kind of hand-off, as the writers append them (L3: the grant writes resolved, the spawn hook spawned after); a hand-off waits on the step after its last. */
const STEPS = Object.freeze({
  crew: Object.freeze(['posted', 'stopped', 'released', 'granted', 'resolved', 'spawned', 'failed']),
  pilot: Object.freeze(['posted', 'handed', 'cleared', 'submitted', 'resolved', 'failed']),
});

/** An idle hand-off's detour (idle-listen S5): let go, it waits on the wake, and once woken on the hand-off. */
const DETOUR = Object.freeze({ letgo: 'woken', woken: 'handed' });

/** The step that ends each kind: a crew hand-off is done once spawned, a pilot one once resolved. */
const FINISHED = Object.freeze({ crew: new Set(['spawned', 'failed']), pilot: new Set(['resolved', 'failed']) });
const ID = /^itm_[A-Za-z0-9]{1,40}$/;
const USAGE = 'usage: pilot trace <itm_id>';

function ageOf(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`;
}

/** The rows naming `id` as their item or ticket, oldest first, and the tail: `done` or `waiting: <step>, <age>`. */
export function timeline(rows, id, now) {
  const valid = rows.filter((row) => row && typeof row.step === 'string' && !Number.isNaN(Date.parse(row.at)));
  // The stopped, released, granted and spawned rows carry the ticket, never the item: an item's timeline
  // also takes its ticket's rows from the item's posted row on.
  const posted = valid.find((row) => row.item === id && row.step === 'posted' && row.ticket !== undefined);
  // ...and stops where another hand-off of that ticket is posted.
  const from = posted && Date.parse(posted.at);
  const until = posted
    ? Math.min(Infinity, ...valid.filter((row) => row.ticket === posted.ticket && row.step === 'posted' && row.item !== id && Date.parse(row.at) > from).map((row) => Date.parse(row.at)))
    : 0;
  const mine = valid
    .filter((row) => row.item === id || row.ticket === id || (posted !== undefined && row.ticket === posted.ticket && Date.parse(row.at) >= from && Date.parse(row.at) < until))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // A `held` row is a decline, not a step (ADR NNNN): the hand-off still waits on what it waited on.
  const last = mine.findLast((row) => row.step !== HELD);
  if (last === undefined) return { rows: mine, tail: 'no hand-off' };
  const next = nextOf(last);
  return { rows: mine, tail: next === undefined ? 'done' : `waiting: ${next}, ${ageOf(now - Date.parse(last.at))}` };
}

/** The step a hand-off whose last step is `last` waits on, or undefined once it is finished. */
function nextOf(last) {
  const kind = last.kind === 'crew-handoff' ? 'crew' : 'pilot';
  // The deck's own close of a crew-handoff whose ticket moved on (handoff-self-close spec 4) has no successor to spawn.
  if (FINISHED[kind].has(last.step) || (last.step === 'resolved' && last.agent === 'deck')) return undefined;
  const order = STEPS[kind];
  const detour = kind === 'pilot' ? DETOUR[last.step] : undefined;
  return detour ?? (order.includes(last.step) ? order[order.indexOf(last.step) + 1] : 'unknown');
}

/**
 * The reason a Handoff failed press records (handoff-trace spec 1, A3): the newest `held` reason after the
 * hand-off's last step, else `stalled before <next step>`, else `no trace`. Every value is a code, never text.
 */
export function failedReason(rows, id) {
  const mine = timeline(rows, id, 0).rows;
  const at = mine.findLastIndex((row) => row.step !== HELD);
  const declined = mine.slice(at + 1).findLast((row) => typeof row.reason === 'string' && REASON.test(row.reason));
  if (declined) return declined.reason;
  if (at === -1) return 'no trace';
  return `stalled before ${nextOf(mine[at]) ?? 'unknown'}`;
}

function rowsOf(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  return text.split('\n').flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line)] : [];
    } catch {
      return []; // a torn line from a crashed writer is skipped, not fatal
    }
  });
}

/** Every trace row, the rotated `.old` file's first, then the live one's; a torn line is skipped. Throws on an unreadable file. */
export function traceRows() {
  const file = traceFile();
  return [...rowsOf(`${file}.old`), ...rowsOf(file)];
}

// A row's values came from a file anyone on the machine can write: no control character reaches the terminal.
const shown = (value) => String(value).replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ');

function lineOf(row) {
  const ids = ['item', 'ticket', 'agent', 'session', 'reason'].filter((name) => row[name] !== undefined).map((name) => `${name}=${shown(row[name])}`);
  return [shown(row.at), shown(row.step), shown(row.kind ?? '-'), ...ids].join(' ');
}

/** `pilot trace <itm_id>`: prints the rows, then the tail. Exit 0, 2 on a bad id or extra argument. */
export async function trace(argv, { say = (text) => process.stdout.write(text), complain = (text) => process.stderr.write(text), now = Date.now() } = {}) {
  const [id, ...rest] = argv;
  if (!ID.test(id ?? '') || rest.length > 0) {
    complain(`pilot trace: ${USAGE}\n`);
    return 2;
  }
  let rows;
  try {
    rows = traceRows();
  } catch (err) {
    complain(`pilot trace: cannot read ${traceFile()}: ${err.message}\n`);
    return 1;
  }
  const seen = timeline(rows, id, now);
  // The newest deck start first (spec 9): which code took the steps below.
  const started = rows.filter((row) => row?.step === 'deck started' && !Number.isNaN(Date.parse(row.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
  if (started) say(`deck: ${shown(started.root ?? '-')} ${shown(started.version ?? '-')} since ${shown(started.at)}\n`);
  say(seen.rows.length ? seen.rows.map((row) => `${lineOf(row)}\n`).join('') : `no trace rows for ${id}\n`);
  say(`${seen.tail}\n`);
  return 0;
}
