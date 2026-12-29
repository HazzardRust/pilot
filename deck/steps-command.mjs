/**
 * `pilot steps`: the list of standard steps, with `--recent` this repository's recent steps, and with `set` one
 * change read as a JSON object on stdin. A client of `/api/steps`, since only the deck writes its store.
 */

import { text as readAll } from 'node:stream/consumers';

import { bearer } from '../hooks/lib/deck-secret.js';
import { FORM, partsOf, wordingOf } from './standard-steps.mjs';
import { deckUrl } from './tools.mjs';

const TIMEOUT_MS = 5000;
const SET = '`pilot steps set` changes one from {"name":…,"do":…,"see":…,"fixed":…} or {"name":…,"drop":true} on stdin';
const USAGE = `usage: pilot steps [--recent] | pilot steps set; ${SET}`;

const shown = (step) => [step.name, `  ${wordingOf(step)}`, `  parts: ${partsOf(step).join(', ') || 'none'}`, ...(step.fixed ? [`  fixed part: ${step.fixed}`] : []), ...(step.changedAt ? [`  changed ${step.changedAt} from ${step.changedFrom}`] : [])].join('\n');

/** Answers the exit code: 0 printed or set, 1 the deck refused or did not answer, 2 malformed input. */
export async function steps(argv, { cwd = process.cwd(), url, input = process.stdin, say = (text) => process.stdout.write(text), complain = (text) => process.stderr.write(text) } = {}) {
  const [word, ...extra] = argv;
  if (extra.length > 0 || ![undefined, '--recent', 'set'].includes(word) || (word === 'set' && input.isTTY)) {
    complain(`${USAGE}\n`);
    return 2;
  }
  let body;
  if (word === 'set') {
    body = await readAll(input);
    try {
      JSON.parse(body);
    } catch (err) {
      complain(`pilot steps: stdin is not one JSON object: ${err.message}\n${USAGE}\n`);
      return 2;
    }
  }
  try {
    const query = word ? `?${word === 'set' ? 'from' : 'recent'}=${encodeURIComponent(cwd)}` : '';
    const response = await fetch(`${url ?? deckUrl()}/api/steps${query}`, {
      headers: { 'content-type': 'application/json', ...bearer() },
      ...(body === undefined ? {} : { method: 'POST', body }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) {
      complain(`pilot steps: ${answer.error ?? `the deck answered ${response.status}`}\n`);
      return 1;
    }
    say(`${answer.steps.map(shown).join('\n\n')}\n\nName a step in a post as ${FORM}; ${SET}\n`);
    if (answer.recent) say(`\nrecent steps, newest first:\n${answer.recent.map((each) => `${each.at} ${each.ticket ?? '-'} ${each.text}`).join('\n') || `none for ${cwd}`}\n`);
    return 0;
  } catch (err) {
    complain(`pilot steps: ${err.code === 'NO_DECK_SECRET' ? '' : 'the deck did not answer: '}${err.message}\n`);
    return 1;
  }
}
