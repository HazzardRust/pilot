/** How a landing, an integration or the lander's gate installs a repository's packages, by the command `repo-tools.mjs` names, and why an install failed. */

import { spawnSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { findCredential } from '../deck/credential.mjs';
import { toolsIn } from './repo-tools.mjs';

/** The most characters of a tool's reason that are repeated. */
const REASON_MOST = 300;

/** npm's mark on each line of a failure: `npm error`, `npm ERR!` before npm 10. */
const NPM_ERROR = /^npm (?:error|ERR!)\s*/;
/** What npm prints around its reason: the code, where it ran, and where its log is. */
const NPM_FRAME = /^(?:(?:code|errno|syscall|path|signal|command)\b|A complete log of this run)/;

/**
 * The first line of a failed install's output that says why. npm marks its lines and frames the reason with others;
 * pnpm prints `ERR_PNPM_…` on stdout and leaves stderr empty; for any other tool it is the first line that is no warning.
 */
function reasonIn(stderr, stdout) {
  const text = stripVTControlCharacters(stderr.trim() || stdout);
  const lines = text.split(/[\r\n]+/).map((line) => line.trim()).filter(Boolean);
  const npm = lines.filter((line) => NPM_ERROR.test(line)).map((line) => line.replace(NPM_ERROR, '')).filter((line) => line && !NPM_FRAME.test(line));
  const why = npm[0] ?? lines.find((line) => line.startsWith('ERR_'))
    ?? lines.find((line) => !NPM_ERROR.test(line) && !/^(?:npm )?warn/i.test(line)) ?? 'it printed no reason';
  if (findCredential(why)) return 'its output was withheld';
  return why.length > REASON_MOST ? `${why.slice(0, REASON_MOST - 1)}…` : why;
}

/** Install the packages of the repository in `cwd` under `env`, if it has any; throws one line, `<command> exited <n>: <reason>` or the refusal of a repository whose install is not known. */
export function installPackages(cwd, { env = process.env } = {}) {
  const { install } = toolsIn(cwd, env);
  if (install === null) return;
  if (install.missing) throw new Error(install.missing);
  const { command } = install;
  // A command string and a shell: `npm` is `npm.cmd` on Windows. No output limit: Node would stop a talkative install at 1 MB.
  const run = spawnSync(command, { cwd, env, shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: Infinity, windowsHide: true });
  if (run.status === 0) return;
  // `pilot.install` is the repository's own text, so it can hold a token too.
  const name = findCredential(command) ? 'pilot.install' : command;
  if (run.error) throw new Error(`${name} could not start: ${run.error.message}`);
  throw new Error(`${name} ${run.signal ? `was killed by ${run.signal}` : `exited ${run.status}`}: ${reasonIn(run.stderr, run.stdout)}`);
}
