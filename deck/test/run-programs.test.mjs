/** S1 of run-from-deck: a post's program is found in full, or refused, against this system's real programs. */
import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { isWindows } from '../../hooks/lib/platform.js';
import { DeckRefusal } from '../deck-refusal.mjs';
import { argumentsFor, programFor } from '../run-programs.mjs';

const refused = (asked, why) => assert.throws(() => programFor({ command: 'x', ...asked }), (err) => err instanceof DeckRefusal && why.test(err.message), JSON.stringify(asked));

/** A folder first on PATH for the length of one test, holding `files`. */
function onPath(t, files) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'run-programs-')));
  for (const [name, mode] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), '', { mode });
  const before = process.env.PATH;
  process.env.PATH = [dir, before].join(path.delimiter);
  t.after(() => {
    process.env.PATH = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('bash is a full path, and on Windows Git Bash whatever PATH says', () => {
  const bash = programFor({ program: 'bash', command: 'ls' });
  assert.ok(path.isAbsolute(bash.program));
  assert.equal(bash.name, 'bash');
  assert.equal(bash.takesLines, true);
  if (!isWindows()) return;
  assert.match(bash.program, /\\Git\\bin\\bash\.exe$/i);
  assert.equal(programFor({ program: 'git bash', command: 'ls' }).program, bash.program);
  assert.equal(programFor({ program: 'bash.exe', command: 'ls' }).program, bash.program);
  assert.equal(programFor({ program: 'cmd', command: 'dir' }).takesLines, false);
});

test("Windows' own programs are found in its folder, whatever SystemRoot says", { skip: !isWindows() && 'Windows only' }, (t) => {
  const { program, args } = programFor({ program: 'cmd', command: 'x' });
  const line = argumentsFor(program, args, 'x');
  const { SystemRoot } = process.env;
  t.after(() => (process.env.SystemRoot = SystemRoot));
  process.env.SystemRoot = os.tmpdir();
  assert.equal(programFor({ program: 'cmd', command: 'x' }).program, program);
  assert.equal(argumentsFor(program, args, 'x'), line);
});

test('a shell given by its path takes the command as the same shell by name, and neither takes args', () => {
  const { program, args } = programFor({ program: 'bash', command: 'ls' });
  assert.deepEqual(programFor({ program, command: 'ls' }), { program, args, takesLines: true });
  refused({ program: 'bash', args: ['-x'] }, /takes no args/);
  refused({ program, args: ['-x'] }, /takes no args/);
});

test('a name off the list is looked up on PATH, its arguments kept', (t) => {
  const file = isWindows() ? 'off-the-list.exe' : 'off-the-list';
  const dir = onPath(t, { [file]: 0o755 });
  assert.deepEqual(programFor({ program: 'off-the-list', args: ['-e'], command: '1' }), { program: path.join(dir, file), args: ['-e'], takesLines: true });
  assert.equal(programFor({ program: process.execPath, command: '1' }).program, process.execPath);
});

test('what cannot be found, or is no program, is refused with the reason', (t) => {
  const dir = onPath(t, { 'batch-only.cmd': 0o755, 'plain.txt': 0o644, 'run.bat': 0o755 });
  refused({ program: '' }, /name the program/);
  refused({ program: 'no-such-program-here' }, /no program named/);
  refused({ program: './node' }, /not a full path/);
  refused({ program: 'bin/node' }, /not a full path/);
  refused({ program: path.join(dir, isWindows() ? 'gone.exe' : 'gone') }, /there is no program at/);
  refused({ program: path.join(dir, 'plain.txt') }, isWindows() ? /not an \.exe or \.com/ : /there is no program at/);
  if (!isWindows()) return refused({ program: 'cmd' }, /was not found/);
  for (const program of [path.join(dir, 'run.bat'), path.join(dir, 'run.bat. '), 'run.bat', 'batch-only', 'batch-only.CMD']) refused({ program }, /name cmd as the program/);
  refused({ program: '\\\\server\\share\\x.exe' }, /not a full path/);
  return undefined;
});
