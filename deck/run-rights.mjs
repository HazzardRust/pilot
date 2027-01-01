/**
 * Administrator rights for a Run card on Windows (run-from-deck spec 13, L4): which programs may have them, and whether
 * this computer asks before it gives them. Nothing here asks Windows for rights; `run-host.mjs` does, at a press.
 */
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, realpathSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

import { runProgram } from './run-program.mjs';

/** Windows' own name for its folder, so a changed environment variable points nowhere else. */
export const windowsFolder = () => realpathSync.native('\\\\?\\GLOBALROOT\\SystemRoot');

/** Whether Windows refuses `change` to this account. Any other failure is thrown: it tells nothing about what the account may do. */
function isDenied(change) {
  try {
    change();
    return false;
  } catch (err) {
    if (err.code === 'EPERM' || err.code === 'EACCES') return true;
    throw err;
  }
}

/** Whether this account can put nothing into `folder`. Tried for real: some folders take a file and no folder, and no list of them is whole. */
function isClosed(folder) {
  const entry = path.win32.join(folder, `pilot-check-${randomUUID()}`);
  const closed = isDenied(() => mkdirSync(entry)) && isDenied(() => closeSync(openSync(entry, 'wx')));
  if (closed) return true;
  try {
    rmSync(entry, { recursive: true, force: true });
  } catch (err) {
    console.error(`[deck] ${entry} could not be removed:`, err.message);
  }
  return false;
}

/**
 * Whether `program` may have administrator rights (E17): in the Windows or a Program Files folder by its real path, where this
 * account can change neither the file nor any folder above it. A link is refused, since it can be pointed elsewhere later.
 */
export function isProtected(program) {
  try {
    const windows = windowsFolder();
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    // A colon past the drive's names a stream hidden in a file or folder, whose rights are not those of the folder above.
    if (program.slice(2).includes(':') || !same(realpathSync.native(program), program)) return false;
    // Opening a read-only file to write is refused to those who could make it writable too, so it would prove nothing below.
    if ((statSync(program).mode & 0o200) === 0) return false;
    const above = [];
    for (let folder = path.win32.dirname(program); above.at(-1) !== folder; folder = path.win32.dirname(folder)) above.push(folder);
    const roots = [windows, ...['Program Files', 'Program Files (x86)'].map((name) => path.win32.join(windows, '..', name))];
    const root = above.findIndex((folder) => roots.some((one) => same(folder, one)));
    if (root === -1) return false;
    // An account that can change Windows' own folder has administrator rights already, so there is nothing to keep from it.
    if (!isClosed(windows)) return true;
    return isDenied(() => closeSync(openSync(program, 'r+'))) && above.slice(0, root + 1).every(isClosed);
  } catch {
    return false; // a path or a folder that can't be tried is not known to be protected
  }
}

const said = (run, program, args) =>
  new Promise((resolve) => {
    run(path.win32.join(windowsFolder(), 'System32', program), args, { timeout: 10_000, windowsHide: true }, (err, stdout) => resolve(err ? undefined : stdout));
  });

/**
 * Whether Windows asks before it gives this deck's commands administrator rights: false when its prompts are off, when it is
 * set never to ask an administrator, or when the deck has the rights already; undefined when that can't be read.
 */
export async function readAsking(run = runProgram) {
  const [policy, groups] = await Promise.all([
    said(run, 'reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', '/reg:64']),
    said(run, 'whoami.exe', ['/groups']),
  ]);
  if (/^\s*(EnableLUA|ConsentPromptBehaviorAdmin)\s+REG_DWORD\s+0x0\s*$/im.test(policy ?? '')) return false;
  if (/S-1-16-(12288|16384)\b/.test(groups ?? '')) return false; // a program running with administrator rights, or as Windows itself
  return policy === undefined || groups === undefined ? undefined : true;
}

const REREAD_MS = 60_000;
let asking;
let readAt = -Infinity;

/** `readAsking`'s last answer, at once; one over a minute old is read again behind it, so no page waits. */
export function windowsAsks() {
  if (Date.now() - readAt > REREAD_MS) {
    readAt = Date.now();
    readAsking().catch((err) => console.error('[deck] whether Windows asks for rights could not be read:', err.message)).then((now) => (asking = now));
  }
  return asking;
}
