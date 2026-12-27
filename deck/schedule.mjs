/**
 * `pilot ready` (co-pilot-successor spec 6, 7, 8; L8): which slices of a ticket's run may start now, asked of the deck and
 * printed; it writes nothing to the deck. The rule is `startable`'s.
 */

import { bearer } from '../hooks/lib/deck-secret.js';
import { startable } from './startable.mjs';
import { identifierOf } from './status.mjs';
import { deckUrl } from './tools.mjs';
import { listeningRepo } from './wait.mjs';

export { startable };

const USAGE = 'usage: pilot ready --ticket <id> --slots <n>';

/** How long the deck has to answer before this calls it down. */
const TIMEOUT_MS = 5000;

function parseFlags(argv) {
  const flags = {};
  for (let at = 0; at < argv.length; at += 2) {
    const field = { '--ticket': 'ticket', '--slots': 'slots' }[argv[at]];
    const value = argv[at + 1];
    if (!field || value === undefined || value.startsWith('--') || field in flags) throw new Error(USAGE);
    flags[field] = value;
  }
  if (flags.ticket === undefined || flags.slots === undefined) throw new Error(USAGE);
  if (!/^\d+$/.test(flags.slots)) throw new Error(`slots must be a whole number, not ${flags.slots}`);
  return { ...flags, slots: Number(flags.slots) };
}

/**
 * `ticket`'s record answer from the deck, `{ answer }`, or `{ why }` in one line: the deck is down or refused, or the
 * ticket has no record. Asks for the record of the main checkout `cwd` belongs to, so a worktree finds its run.
 */
export async function askRecord(ticket, { cwd = process.cwd(), url } = {}) {
  let answer;
  let where = url ?? 'the deck';
  try {
    where = url ?? deckUrl();
    const query = new URLSearchParams({ repo: listeningRepo(cwd), ticket });
    const response = await fetch(`${where}/api/record?${query}`, { headers: bearer(), signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) {
      const refusal = await response.json().catch(() => ({}));
      return { why: refusal.error ?? `the deck answered ${response.status}` };
    }
    answer = await response.json();
  } catch (err) {
    return { why: `${where} did not answer: ${err.message}` };
  }
  return answer?.record ? { answer } : { why: `ticket ${ticket} has no record` };
}

/**
 * `pilot ready --ticket <id> --slots <n>`: one line per start, `S<n> from <feat|branch>`, or
 * `none`. Answers the exit code: 0 printed, 1 the deck is down or the ticket has no record, 2 a malformed flag.
 */
export async function ready(argv, { cwd = process.cwd(), url, say = (text) => process.stdout.write(text), complain = (text) => process.stderr.write(text) } = {}) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) {
    say(`${USAGE}\n`);
    return 0;
  }
  let flags;
  try {
    flags = parseFlags(argv);
  } catch (err) {
    complain(`pilot ready: ${err.message}\n`);
    return 2;
  }
  const { answer, why } = await askRecord(flags.ticket, { cwd, url });
  if (why) {
    complain(`pilot ready: ${why}\n`);
    return 1;
  }
  const starts = startable(answer.record.slices ?? [], flags.slots);
  say(starts.length ? starts.map(({ slice, from }) => `${identifierOf(slice) ?? slice} from ${from}\n`).join('') : 'none\n');
  return 0;
}
