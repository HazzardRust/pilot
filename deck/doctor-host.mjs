/** `pilot doctor`'s rows on what this repository uses: its host, and its install and test commands. Reads only. */

import { toolRows } from '../scripts/tools-cli.mjs';
import { HOST_KEY, HOST_NAMES, hostOf } from './host.mjs';

/** The server `origin` is on, by its name alone (never the user or token beside it); null for a folder or no origin. */
function originServer(git) {
  let url;
  try {
    url = git(['remote', 'get-url', 'origin']).trim();
  } catch {
    return null;
  }
  // `git@server:path`; one letter before the colon is a Windows drive.
  const short = /^(?:[^@/\s]+@)?([\w.-]{2,}):(?!\/\/)/.exec(url);
  return (short?.[1] ?? URL.parse(url)?.hostname ?? '').toLowerCase() || null;
}

/** Whether `pilot.host` is set, with `--local` by the repository itself. */
function hostSet(git, ...scope) {
  try {
    git(['config', ...scope, '--get', HOST_KEY]);
    return true;
  } catch {
    return false;
  }
}

/** The server pilot takes for GitHub though the repository does not say so: `origin`'s when it is not GitHub's own, else null. */
function assumedServer(git) {
  if (hostOf(git) !== 'github' || hostSet(git, '--local')) return null;
  const server = originServer(git);
  return server && /^(ssh\.)?github\.com$/.test(server) ? null : server;
}

/**
 * The host row: `pilot.host`'s forge and, at github or gitlab, its CLI on PATH and signed in. At `none` no
 * host CLI is touched. An `origin` on a GitLab server fails unless `pilot.host` names another host than github or the
 * repository sets it itself (A14); with it unset, one on a server pilot does not know is a warning at best. `signedIn` reads an exit status, so no token reaches a row.
 */
export function hostRow({ git, hostFor, onPath, cwd }) {
  const name = 'host';
  let host;
  try {
    host = hostFor(cwd, { git });
  } catch (error) {
    return { name, verdict: 'fail', detail: error.message, steps: [`git config pilot.host ${HOST_NAMES.join('|')}`] };
  }
  if (host === null) return { name, verdict: 'pass', detail: 'none: no host CLI is used' };
  const server = assumedServer(git);
  if (server && /(^|\.)gitlab\./.test(server)) {
    return { name, verdict: 'fail', detail: `origin is on ${server}, and pilot takes it for GitHub: this repository sets no ${HOST_KEY}`, steps: ['pilot host gitlab --local'] };
  }
  // The forge as the setting names it; **Host** carries only its `cli` (itm_6eca66849bdb).
  const which = hostOf(git);
  const { cli } = host;
  const found = onPath(cli);
  if (found === false) return { name, verdict: 'fail', detail: `${which}: ${cli} is not on PATH`, steps: [`install ${cli} and put it on PATH`] };
  if (found !== true) return { name, verdict: 'cannot tell', detail: `${which}: \`${cli} --version\` gave no answer doctor can read` };
  let signedIn;
  try {
    signedIn = host.signedIn();
  } catch (error) {
    return { name, verdict: 'fail', detail: `${which}: ${error.message}` };
  }
  if (signedIn && server && !hostSet(git)) {
    return { name, verdict: 'warn', detail: `github is assumed for ${server}, a server pilot does not know`, steps: HOST_NAMES.map((one) => `pilot host ${one} --local`) };
  }
  return signedIn
    ? { name, verdict: 'pass', detail: `${which}: ${cli} signed in` }
    : { name, verdict: 'fail', detail: `${which}: ${cli} is not signed in`, steps: [`run \`${cli} auth login\``] };
}

/** The install and the test pilot will run in `cwd`'s repository, a warning where one is not known; none outside a repository. */
export const commandRows = (cwd) =>
  toolRows(cwd)
    .filter(({ name }) => name !== 'one test file')
    .map(({ name, text, missing }) => ({ name: `${name} command`, verdict: missing ? 'warn' : 'pass', detail: text }));
