/**
 * `pilot tools` (repo-tools spec 10; A5): prints how pilot installs, tests and runs one test file in this repository,
 * each with the setting or file it came from. It starts nothing but git; an agent runs the printed line itself.
 */

import { findCredential } from '../deck/credential.mjs';
import { git } from './pilot-branch.mjs';
import { toolsIn } from './repo-tools.mjs';

/** An answer's command, or its source's name alone when its text holds a credential. */
export const shownCommand = ({ command, from }) => (findCredential(command) ? `${from}, its text withheld: it looks like a credential` : command);

/** The one row's text: the command and where it came from, or the refusal. */
function row(name, answer) {
  if (answer === null) return { name, text: `nothing to ${name}`, missing: false };
  if (answer.missing) return { name, text: `not known; ${answer.missing}`, missing: true };
  // `testFile` takes a real name only, so the row asks for one and prints it as the place to fill in.
  return { name, text: `${shownCommand(answer)} (${answer.from})`.replace('"FILE"', '"<file>"'), missing: false };
}

/** The three commands of the repository holding `cwd`, from its root; none outside a repository. */
export function toolRows(cwd) {
  let root;
  try {
    root = git(cwd, 'rev-parse', '--show-toplevel');
  } catch {
    return [];
  }
  const tools = toolsIn(root, process.env, { asWritten: true });
  return [row('install', tools.install), row('test', tools.test()), row('one test file', tools.testFile('FILE'))];
}

/** The CLI: 0 printed, 1 outside a repository, 2 on any argument. */
export function main(args) {
  if (args.length > 0) {
    process.stderr.write('usage: pilot tools\n');
    return 2;
  }
  const rows = toolRows(process.cwd());
  if (rows.length === 0) {
    process.stderr.write('pilot tools: not in a git repository\n');
    return 1;
  }
  for (const { name, text } of rows) process.stdout.write(`${name}: ${text}\n`);
  return 0;
}
