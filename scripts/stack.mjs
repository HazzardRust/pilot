/**
 * The stack of feature PRs (audit-f14 L5, L6): the one rule for which branch a feature PR is based on.
 * A run's record base never changes (L6); the PR's base is worked out from it on every write.
 */

import { isPilotBase } from './pilot-branch.mjs';

/** How many PRs on the lower head are read, so a fork's PR of the same branch name cannot hide this repository's. */
const LIST_LIMIT = 30;

/**
 * The base a feature PR targets, from the run record's `base`: the pilot branch `name`, or the legacy `pilot`
 * before the move, is `name` (`isPilotBase`; user-pilot-branch L1, L8); `main`, an old main-cut record, is `name`
 * too (no-main-cut A3); `feat/<N>` stays `feat/<N>` while N's own-repository PR does not read merged on `host`,
 * then `name`. Never the default branch, and origin is never asked for it. Throws on any other base, or when the
 * host cannot be asked.
 */
export function prBase({ host, base, name }) {
  if (isPilotBase(base, name) || base === 'main') return name;
  if (typeof base !== 'string' || !/^feat\//.test(base)) throw new Error(`record base ${JSON.stringify(base)} is not ${name} or feat/<slug>`);
  const merged = host.reviews({ head: base, state: 'merged', limit: LIST_LIMIT }).some((pr) => pr?.crossRepo === false && pr.state === 'merged');
  return merged ? name : base;
}
