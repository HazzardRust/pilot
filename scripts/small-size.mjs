/**
 * `pilot small --ticket <id>` (ADR small-jobs): the size of the small job on this branch, measured from its diff and
 * never from the agent that wrote it. The deck measures its gate2 the same way (`gate-reads.mjs`).
 */

import { askRecord } from '../deck/schedule.mjs';
import { KEEP_SMALL, SMALL, judge } from '../deck/small.mjs';
import { git as gitAt } from './pilot-branch.mjs';
import { sizeOf } from './small-diff.mjs';

const USAGE = 'usage: pilot small --ticket <id>';

/** 0 it is small, 3 it is not and the user is asked, 1 it could not be measured, 2 usage. */
export async function main(argv, { cwd = process.cwd(), url, say = (text) => process.stdout.write(text), complain = (text) => process.stderr.write(text) } = {}) {
  const [flag, ticket, ...rest] = argv;
  if (flag !== '--ticket' || !ticket || ticket.startsWith('--') || rest.length) {
    complain(`pilot small: ${USAGE}\n`);
    return 2;
  }
  const { answer, why } = await askRecord(ticket, { cwd, url });
  if (why) {
    complain(`pilot small: ${why}\n`);
    return 1;
  }
  try {
    const git = (...args) => gitAt(cwd, ...args);
    const head = git('rev-parse', 'HEAD').trim();
    const size = sizeOf(git, head);
    const { ok, line } = judge(size, answer.small ?? SMALL.lines);
    const ask = ok || (size.protectedPath ?? size.unread) !== undefined ? '' : `; ask the user: ${KEEP_SMALL}, or a full job`;
    say(`${ok ? 'small' : 'NOT small'}: ${line}${(size.protectedPath ?? size.unread) === undefined ? `, at ${head.slice(0, 7)}` : ''}${ask}\n`);
    return ok ? 0 : 3;
  } catch (err) {
    complain(`pilot small: the change could not be measured: ${String(err.stderr || err.message).trim().split('\n')[0]}\n`);
    return 1;
  }
}
