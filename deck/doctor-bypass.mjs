/**
 * The doctor's bypass opt-ins row (bypass-opt-in spec 7), out of `doctor.mjs` so that file stays under the
 * deck's line bar. Read-only and always a pass: an opt-in is the user's choice, so the row only names them.
 */
import { bypassedRepos, isBypassed, repoToplevel } from '../scripts/bypass.mjs';

/** The step for the repository `cwd` is in: whether it is opted in and the command that changes it; none outside a repository. */
function thisRepoSteps(cwd, home) {
  if (!cwd || repoToplevel(cwd) === null) return [];
  return isBypassed(cwd, { home })
    ? ['this repository: on; pilot bypass off reverts it']
    : ['this repository: off; pilot bypass on, typed in a terminal, opts it in'];
}

/** Every opted-in repository key, comma-separated in file order, `none`, or `unreadable` for a file `bypass off` refuses to touch; one step for `cwd`'s repository. */
export function bypassRow({ home, cwd } = {}) {
  const repos = bypassedRepos({ home });
  const detail = repos === null ? 'unreadable' : repos.length ? repos.join(', ') : 'none';
  // An unreadable file cannot say on or off, and `bypass on` would refuse it: no step rather than a wrong one.
  return { name: 'bypass opt-ins', verdict: 'pass', detail, steps: repos === null ? [] : thisRepoSteps(cwd, home) };
}
