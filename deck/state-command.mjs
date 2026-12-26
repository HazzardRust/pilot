/**
 * `pilot state --ticket <id>` (run-facts S1, spec 4): a job as the deck knows it, for a terminal or another agent: its
 * parts, its agents, the last red check and the note, each with its age. It asks the deck and writes nothing.
 */
import { ageOf, quietWords } from './run-state.mjs';
import { askRecord } from './schedule.mjs';
import { identifierOf } from './status.mjs';
import { printable } from './store-gone.mjs';

const USAGE = 'usage: pilot state --ticket <id>';

/** The lines of a readable state (`runState`), read at `now`. */
export function stateLines(state, now = Date.now()) {
  const age = (at) => ageOf(at, now);
  const part = (row) => [
    `${row.slice}: ${row.state || 'planned'}${row.at ? `, ${age(row.at)}` : ''}`,
    row.waits && `waits for ${row.waits}`,
    row.branch && `branch ${row.branch}`,
    row.worktree && `worktree ${row.worktree}`,
  ].filter(Boolean).join('; ');
  const agent = (row) => {
    const again = row.stop && row.live ? `, stopped ${age(row.stop)}, then heard ${age(row.heard)}` : '';
    const since = row.live ? again || `, ${quietWords(row, age)}` : `, stopped ${age(row.stop)}`;
    return `${row.agent}${row.slice ? ` ${row.slice}` : ''}: started ${age(row.start)}${since}`;
  };
  const free = state.parts.filter((row) => row.ready).map((row) => identifierOf(row.slice) ?? row.slice);
  return [
    ...(state.note ? [`note (${age(state.note.at)}): ${state.note.text}`] : []),
    'parts:', ...(state.parts.length ? state.parts.map((row) => `  ${part(row)}`) : ['  none']),
    `can start now: ${free.join(', ') || 'none'}`,
    'agents:', ...(state.agents.length ? state.agents.map((row) => `  ${agent(row)}`) : ['  none recorded']),
    `last red check: ${state.red ? `${state.red.where} on ${state.red.branch ?? 'no branch'}, ${age(state.red.at)}` : 'none'}`,
  ].map((line) => printable(line.replace(/\s+/g, (space) => (/^ +$/.test(space) ? space : ' '))));
}

/** The command: 0 printed, 1 no deck or no record, 2 usage. */
export async function state(argv, { say = (text) => process.stdout.write(text), complain = (text) => process.stderr.write(text), ...where } = {}) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) {
    say(`${USAGE}\n`);
    return 0;
  }
  const [flag, ticket, ...rest] = argv;
  if (flag !== '--ticket' || !ticket || ticket.startsWith('--') || rest.length) {
    complain(`pilot state: ${USAGE}\n`);
    return 2;
  }
  const { answer, why } = await askRecord(ticket, where);
  // A deck older than this command answers a record with no state.
  const missing = why ?? (answer.state ? null : 'the deck is older than this command; restart it');
  if (missing) {
    complain(`pilot state: ${missing}\n`);
    return 1;
  }
  say(`${stateLines(answer.state).join('\n')}\n`);
  return 0;
}
