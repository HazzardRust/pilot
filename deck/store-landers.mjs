/**
 * The standing lander's record (standing-lander A4, A5, A8): one per repository in `deck.json`'s `landers` map, keyed
 * by the repository, `{ pid, startedAt, lastMoveAt, moveless, toldAt?, heardAt?, idleAt?, ending?, counted? }`. Persisted, so a restarted daemon
 * finds the lander it started; the live record is the claim, so no reply on a gate2 holds the queue. `toldAt` is the
 * newest landing settle a wait has told it (QA-F1), `heardAt` the newest reply (landing-fixes A4); `idleAt` marks a lander that ended at its idle clock (QA-F2);
 * `ending` names the file its output went to, for `endingOf` (usage-limit-wait L1), and `counted` marks one whose exit was judged and `moveless` settled by it, so it is never counted again and its pid never asked about.
 */

import { repoKey } from './items.mjs';
import { isMap, readDeck, writeDeck } from './store-core.mjs';
import { deckSnapshot } from './store-snapshot.mjs';

const optionalText = (value) => value === undefined || typeof value === 'string';

/** The record's fields as stored: a pid and the moveless count are integers, the stamps ISO strings. */
const isRecord = (record) =>
  isMap(record) && Number.isInteger(record.pid) && typeof record.startedAt === 'string'
  && typeof record.lastMoveAt === 'string' && Number.isInteger(record.moveless)
  && optionalText(record.toldAt) && optionalText(record.heardAt) && optionalText(record.idleAt) && optionalText(record.ending) && (record.counted === undefined || record.counted === true);

/** The stored fields alone, the optional stamps only when set. */
const fieldsOf = ({ pid, startedAt, lastMoveAt, moveless, toldAt, heardAt, idleAt, ending, counted }) => ({
  pid, startedAt, lastMoveAt, moveless, ...(toldAt === undefined ? {} : { toldAt }), ...(heardAt === undefined ? {} : { heardAt }),
  ...(idleAt === undefined ? {} : { idleAt }), ...(ending === undefined ? {} : { ending }), ...(counted === undefined ? {} : { counted }),
});

/** `repo`'s lander record, a copy of its own, or null when it has none or the stored one is malformed. */
export function readLander(repo, deck = deckSnapshot()) {
  const { landers } = deck;
  const record = isMap(landers) ? landers[repoKey(repo)] : undefined;
  return isRecord(record) ? fieldsOf(record) : null;
}

/** Store `record` as `repo`'s lander, or drop it with null. A malformed record is refused, never stored. `unwritten` is a deck the caller writes. */
export function writeLander(repo, record, unwritten) {
  if (record !== null && !isRecord(record)) throw new TypeError(`a lander record for ${repo} needs pid, startedAt, lastMoveAt and moveless`);
  const deck = unwritten ?? readDeck();
  const landers = isMap(deck.landers) ? { ...deck.landers } : {};
  if (record === null) delete landers[repoKey(repo)];
  else landers[repoKey(repo)] = fieldsOf(record);
  deck.landers = landers;
  if (!unwritten) writeDeck(deck);
}
