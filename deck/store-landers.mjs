/**
 * The standing lander's record (standing-lander A4, A5, A8): one per repository in `deck.json`'s `landers` map, keyed
 * by the repository, `{ pid, startedAt, lastMoveAt, moveless }`. Persisted, so a restarted daemon finds the lander it
 * started; the live record is the claim, so no reply on a gate2 holds the queue.
 */

import { repoKey } from './items.mjs';
import { isMap, readDeck, writeDeck } from './store-core.mjs';

/** The record's fields as stored: a pid and the moveless count are integers, the stamps ISO strings. */
const isRecord = (record) =>
  isMap(record) && Number.isInteger(record.pid) && typeof record.startedAt === 'string'
  && typeof record.lastMoveAt === 'string' && Number.isInteger(record.moveless);

/** `repo`'s lander record, or null when it has none or the stored one is malformed. */
export function readLander(repo) {
  const landers = readDeck().landers;
  const record = isMap(landers) ? landers[repoKey(repo)] : undefined;
  return isRecord(record) ? { pid: record.pid, startedAt: record.startedAt, lastMoveAt: record.lastMoveAt, moveless: record.moveless } : null;
}

/** Store `record` as `repo`'s lander, or drop it with null. A malformed record is refused, never stored. */
export function writeLander(repo, record) {
  if (record !== null && !isRecord(record)) throw new TypeError(`a lander record for ${repo} needs pid, startedAt, lastMoveAt and moveless`);
  const deck = readDeck();
  const landers = isMap(deck.landers) ? { ...deck.landers } : {};
  if (record === null) delete landers[repoKey(repo)];
  else landers[repoKey(repo)] = { pid: record.pid, startedAt: record.startedAt, lastMoveAt: record.lastMoveAt, moveless: record.moveless };
  deck.landers = landers;
  writeDeck(deck);
}
