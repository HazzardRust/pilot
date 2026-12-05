/**
 * The doctor's bypass opt-ins row (bypass-opt-in spec 7), out of `doctor.mjs` so that file stays under the
 * deck's line bar. Read-only and always a pass: an opt-in is the user's choice, so the row only names them.
 */
import { bypassedRepos } from '../scripts/bypass.mjs';

/** Every opted-in repository key, comma-separated in file order, or `none`. */
export function bypassRow({ home } = {}) {
  const repos = bypassedRepos({ home });
  return { name: 'bypass opt-ins', verdict: 'pass', detail: repos.length ? repos.join(', ') : 'none' };
}
