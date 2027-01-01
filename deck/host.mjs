/**
 * The host (other-host spec 1-3; L1-L3, A1): the forge `pilot.host` names, and the **Host** verb interface every
 * host call goes through. `hostOf` is the one reader of the setting; `hostFor` hands back its adapter, or null at
 * `none`, where no host CLI starts and a caller reads null as "no review". The two adapters are the only modules
 * that start a host CLI (`deck/host-github.mjs` for `gh`, `deck/host-gitlab.mjs` for `glab`), and every caller
 * reaches one through `hostFor` (S6; `scripts/test/host-bar.test.mjs` is the bar). The one other start is
 * `deck/doctor.mjs`'s PATH presence probe, a fixed `<cli> --version` (S6 seam): not a host call, no repo data.
 *
 * @typedef {{ number: number, state: 'open'|'merged'|'closed', base: string, head: string, headSha: string,
 *   body: string, crossRepo: boolean }} Review
 * @typedef {{ cli: string,
 *   reviews(query: { head?: string, base?: string, state: 'open'|'merged'|'closed'|'all', mine?: boolean, limit?: number }): Review[],
 *   review(n: number): Review,
 *   open(pr: { base: string, head: string, title: string, body: string, draft?: boolean, label?: string }): { number: number, why?: string },
 *   edit(n: number, change: { base?: string, title?: string, body?: string, label?: string, files?: { name: string, bytes: Buffer }[] }): { why?: string },
 *   comment(n: number, body: string): void, upsertComment(n: number, marker: string, body: string): 'posted'|'edited'|'none',
 *   signedIn(): boolean, login(): string | null, checks(sha: string): Check[], testedTrees(sha: string): TestedTree[],
 *   rerunFailed?(runId: number): void, failedLog?(runId: number): string }} Host
 *   `login` is the signed-in account's name, null when signed out; it names the pilot branch (user-pilot-branch L3)
 *   `rerunFailed` and `failedLog` are GitHub's alone (self-right spec 2)
 *   `edit`'s `files` are pictures the `body` names as `./<name>`: GitHub uploads them and puts their addresses there; GitLab takes none
 * @typedef {{ name: string, outcome: 'pass'|'fail'|'pending', runId?: number, cancelled?: true, timedOut?: string, skipped?: true }} Check  one host CI
 *   result on one commit (ci-gate); a failed one names its Actions run where it has one, and says when it was only cancelled, or ran out of time;
 *   a passed one says when it was skipped, so no job ran
 * @typedef {{ name: string, conclusion: string, tree: string | null }} TestedTree  one `gate (<os>)` run and the
 *   tree its `tested-tree` annotation names (cheap-suite L7)
 */

import { assertSendable } from '../scripts/personal.mjs';
import { git as gitAt } from '../scripts/pilot-branch.mjs';
import { ghRun, githubHost } from './host-github.mjs';
import { gitlabHost, glabRun } from './host-gitlab.mjs';

export const HOST_KEY = 'pilot.host';
export const HOST_NAMES = Object.freeze(['github', 'gitlab', 'none']);

/**
 * The host's name from `git config pilot.host`: unset is `github` (L3). Throws, naming the key, on any value off
 * `HOST_NAMES`, so a config value never chooses a CLI unchecked (L2). `git` is `(args) => string`, argv only.
 */
export function hostOf(git) {
  let value;
  try {
    value = git(['config', '--get', HOST_KEY]).replace(/\r?\n$/, '');
  } catch (err) {
    if (err.status === 1) return 'github';
    throw err;
  }
  if (!HOST_NAMES.includes(value)) throw new Error(`${HOST_KEY} names ${JSON.stringify(value)}: not one of ${HOST_NAMES.join(', ')}`);
  return value;
}

/** `host` with every text it sends checked for personal text first, so a refused one starts no host CLI (private-run-files L8). */
function checked(git, host) {
  return {
    ...host,
    open(pr) {
      assertSendable(git, { title: pr.title, body: pr.body });
      return host.open(pr);
    },
    edit(n, change = {}) {
      assertSendable(git, { title: change.title, body: change.body });
      return host.edit(n, change);
    },
    comment(n, body) {
      assertSendable(git, { comment: body });
      return host.comment(n, body);
    },
    upsertComment(n, marker, body) {
      assertSendable(git, { comment: body });
      return host.upsertComment(n, marker, body);
    },
  };
}

/** The **Host** of the repository in `cwd`, or null at `none` (A1). `run` replaces the adapter's CLI runner. */
export function hostFor(cwd, { git = (args) => gitAt(cwd, ...args), run } = {}) {
  const name = hostOf(git);
  if (name === 'none') return null;
  if (name === 'github') return checked(git, githubHost(run ?? ghRun(cwd)));
  if (name === 'gitlab') return checked(git, gitlabHost(run ?? glabRun(cwd)));
  throw new Error(`${HOST_KEY} names ${JSON.stringify(name)}: no adapter`);
}
