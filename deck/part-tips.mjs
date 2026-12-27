/**
 * Where git says a run's branches are pushed (run-facts S1). Synchronous git, so the deck runs it through `offMain`
 * (ADR 0298-deck-never-blocks) and never on its main thread. A push is read here and not from the command's output,
 * which most pushes silence: every push moves its remote-tracking ref, and all worktrees of a repository share those.
 */
import { execFileSync } from 'node:child_process';

/** `{ [branch]: sha }` for each of `branches` some remote holds, as `dir`'s repository last saw it; the newest commit where two remotes differ. */
export function remoteTips(dir, branches) {
  if (branches.length === 0) return {};
  const args = ['for-each-ref', '--sort=committerdate', '--format=%(objectname) %(refname:lstrip=3)', ...branches.map((branch) => `refs/remotes/*/${branch}`)];
  const said = execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, windowsHide: true });
  const tips = {};
  for (const line of said.split('\n')) {
    const [, sha, branch] = /^([0-9a-f]{40,64}) (.+)$/.exec(line.trim()) ?? [];
    if (branches.includes(branch)) tips[branch] = sha;
  }
  return tips;
}
