/** Which program a Run card starts, and how that program takes the command (run-from-deck L10, A10). */
import path from 'node:path';

import { gitBashes, isWindows, onSearchPath, runnable } from '../hooks/lib/platform.js';
import { unstrippedEnv } from '../scripts/pilot-branch.mjs';
import { DeckRefusal } from './deck-refusal.mjs';
import { windowsFolder } from './run-rights.mjs';

const system32 = (...rest) => path.win32.join(windowsFolder(), 'System32', ...rest);
const POWERSHELL = ['-NoProfile', '-NonInteractive', '-Command'];
const BASH = ['--noprofile', '--norc', '-c'];

/** Each named shell's fixed arguments, and where it is; null where this system has none. */
const SHELLS = {
  powershell: { args: POWERSHELL, find: (env) => (isWindows() ? system32('WindowsPowerShell', 'v1.0', 'powershell.exe') : onSearchPath('pwsh', env)) },
  cmd: { args: ['/d', '/s', '/c'], find: () => (isWindows() ? system32('cmd.exe') : null) },
  // Looked for in `process.env`, which ignores a name's case; `env` is a copy that does not, and Git Bash spells PROGRAMFILES.
  'git bash': { args: BASH, find: () => (isWindows() ? gitBashes(process.env)[0] : null) },
  // On Windows never the one on PATH: System32's bash.exe starts Linux.
  bash: { args: BASH, find: (env) => (isWindows() ? gitBashes(process.env)[0] : onSearchPath('bash', env)) },
  zsh: { args: ['-f', '-c'], find: (env) => onSearchPath(isWindows() ? 'zsh.exe' : 'zsh', env) },
};

/** Which named shell `program`, a path or a name, is; undefined for any other program. */
function shellOf(program) {
  const base = (isWindows() ? path.win32 : path.posix).basename(program).toLowerCase().replace(/\.exe$/, '');
  const name = base === 'pwsh' ? 'powershell' : base;
  return Object.hasOwn(SHELLS, name) && (isWindows() || name !== 'cmd') ? name : undefined;
}

/** The absolute path of a program that is not asked for by a shell's name. */
function locate(program, env) {
  const win = isWindows();
  if (win && /\.(bat|cmd)[. ]*$/i.test(program)) throw new DeckRefusal(`${program} is a batch file: name cmd as the program and put the file in the command`);
  const flavour = win ? path.win32 : path.posix;
  if (win ? /^[a-z]:[\\/]/i.test(program) : flavour.isAbsolute(program)) {
    const file = flavour.normalize(program);
    if (win && !/\.(exe|com)$/i.test(file)) throw new DeckRefusal(`${program} is not an .exe or .com file`);
    if (!runnable(file, win)) throw new DeckRefusal(`there is no program at ${program}`);
    return file;
  }
  if (/[\\/:]/.test(program)) throw new DeckRefusal(`${program} is not a full path: give the program's full path, or its name alone`);
  const names = win && !/\.(exe|com)$/i.test(program) ? [`${program}.exe`, `${program}.com`] : [program];
  for (const name of names) {
    const file = onSearchPath(name, env);
    if (file !== null) return file;
  }
  if (win && ['.cmd', '.bat'].some((ending) => onSearchPath(program + ending, env) !== null)) return locate(`${program}.cmd`, env);
  throw new DeckRefusal(`no program named ${program} was found on this computer`);
}

/**
 * What a post's program resolves to, looked up once: its full path, and its arguments less the command, which `startHost`
 * puts in. `takesLines` is false for the one shell that would run only a command's first line. Throws a DeckRefusal.
 */
export function programFor({ program, args = [] }) {
  const env = unstrippedEnv();
  const asked = program.trim().toLowerCase().replace(/\.exe$/, '');
  const name = Object.hasOwn(SHELLS, asked) ? asked : undefined;
  const file = name === undefined ? locate(program, env) : SHELLS[name].find(env);
  if (!file || !runnable(file, isWindows())) throw new DeckRefusal(`${program} was not found on this computer`);
  const shell = name ?? shellOf(file);
  if (shell === undefined) return { program: file, args, takesLines: true };
  if (args.length > 0) throw new DeckRefusal(`${program} takes no args here: put everything in the command`);
  return { program: file, args: SHELLS[shell].args, takesLines: shell !== 'cmd', ...(name && { name }) };
}

/** A command as PowerShell's own quoted text: it reads curly quotes as straight ones, so each is doubled. */
export const quoted = (text) => `'${text.replace(/['\u2018-\u201b]/g, '$&$&')}'`;

/** The command run as typed, in UTF-8, with an exit code that says whether its last line worked. `Out-Default` has what PowerShell formats itself written before the exit, which else drops it, as an `exit` in the command still does. */
const powershellText = (text) =>
  `[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$global:PilotRunOk=$false;. ([scriptblock]::Create(${quoted(text)}+"\`n;\`$global:PilotRunOk=\`$?"))|Out-Default;` +
  'if($global:PilotRunOk){exit 0};if($LASTEXITCODE){exit $LASTEXITCODE};exit 1';

/** One argument as Windows programs read it back; always in quotes, or Git Bash would expand a `*`. */
const windowsArg = (arg) => `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;

/** A marked command as it starts: cmd is told not to look for a program in the command's folder, where anything may have put one. */
export const withRights = (program, text) => (shellOf(program) === 'cmd' ? `set "NoDefaultCurrentDirectoryInExePath=1"&${text}` : text);

/** All the arguments `program` starts with, `text` put in as it takes it: a list, or on Windows the one line it gets. */
export function argumentsFor(program, args, text) {
  const shell = shellOf(program);
  // By its full path: cmd looks for a bare name in the command's folder first, where anything may have put a chcp.cmd.
  if (shell === 'cmd' && isWindows() && text !== undefined) return `${args.join(' ')} ""${system32('chcp.com')}" 65001>nul&${text}"`;
  const all = text === undefined ? args : [...args, shell === 'powershell' ? powershellText(text) : text];
  return isWindows() ? all.map(windowsArg).join(' ') : all;
}
