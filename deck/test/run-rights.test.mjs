/**
 * run-from-deck S4: which commands may ask Windows for administrator rights, and what their card says. The host is a
 * stand-in, or is started without the mark, so nothing here opens Windows' prompt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import { DeckRefusal } from '../deck-refusal.mjs';
import { pressRun } from '../run-command.mjs';
import { startHost } from '../run-host.mjs';
import { printOf, runCard, runFields } from '../run-post.mjs';
import { readAsking } from '../run-rights.mjs';
import { readDeck, writeDeck } from '../store-core.mjs';
import { listItems } from '../store.mjs';
import { postStored, tempDeck } from '../testUtils.mjs';

const WINDOWS = process.platform === 'win32';
const onWindows = { skip: !WINDOWS && 'Windows only' };
const HERE = import.meta.dirname;
const CMD = 'C:\\Windows\\System32\\cmd.exe';
const RUN = { command: 'whoami', program: WINDOWS ? CMD : process.execPath, args: [], dir: HERE };
const postRun = (run = {}) => postStored({ kind: 'question', title: 'Check', body: 'Why.', run: { ...RUN, ...run } });
const read = (id) => listItems().find((item) => item.id === id);
const notes = (item, asks) => runCard(item, Date.now(), () => asks).notes.join('\n');

function aHost() {
  const seen = { starts: [] };
  seen.host = (spec, on) => (seen.starts.push(spec), Object.assign(seen, on), { stop: async () => ({ confirmed: true }) });
  return seen;
}

/** Writes `edit` into the stored run of `id`, as something other than a post could. */
function tamper(id, edit) {
  const deck = readDeck();
  Object.assign(deck.items.find((item) => item.id === id).run, edit);
  writeDeck(deck);
}

test('an unmarked command never asks', (t) => {
  tempDeck(t);
  const seen = aHost();
  for (const extra of [{}, { admin: 'yes' }, { admin: 1 }]) {
    const { id, run } = postRun(extra);
    pressRun(id, printOf(run), { host: seen.host });
    assert.equal('admin' in seen.starts.at(-1), false, JSON.stringify(extra));
    seen.ended({ code: 0, output: '' });
  }
  const { id, run } = postRun();
  tamper(id, { admin: true });
  assert.throws(() => pressRun(id, printOf(run), { host: seen.host }), /not the one you were shown/);
  assert.equal(seen.starts.length, 3);
});

test("a marked command is started with rights, unless the user's account can change its program by then", onWindows, (t) => {
  tempDeck(t);
  const seen = aHost();
  const good = postRun({ admin: true });
  pressRun(good.id, printOf(good.run), { host: seen.host });
  assert.equal(seen.starts[0].admin, true);
  seen.ended({ code: 0, output: '' });

  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-rights-'));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
  const program = path.join(own, 'own.exe');
  fs.copyFileSync(CMD, program);
  const bad = postRun({ admin: true, program });
  pressRun(bad.id, printOf(bad.run), { host: seen.host });
  assert.match(notes(read(bad.id)), /Not started: your account can change its program/);
  assert.equal(seen.starts.length, 1);
});

test("a marked cmd command finds no program in its own folder, and an unmarked one still does", onWindows, async (t) => {
  tempDeck(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-rights-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'netsh.cmd'), '@echo planted\r\n');
  // Set, it would hide the folder from both; a computer as it comes has it unset.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^NoDefaultCurrentDirectoryInExePath$/i.test(name)));
  const printed = async (mark) => {
    const seen = aHost();
    const { id, run } = postRun({ args: ['/d', '/s', '/c'], command: 'netsh /?', dir, ...mark });
    pressRun(id, printOf(run), { host: seen.host });
    seen.ended({ code: 0, output: '' });
    const { program, args, text } = seen.starts[0];
    return (await new Promise((ended) => startHost({ program, args, text, dir, env }, { ready() {}, ended }))).output;
  };
  assert.match(await printed({}), /^planted/);
  assert.match(await printed({ admin: true }), /netsh \[/);
});

test('a declined prompt says so', onWindows, (t) => {
  tempDeck(t);
  const seen = aHost();
  const { id, run } = postRun({ admin: true });
  pressRun(id, printOf(run), { host: seen.host });
  assert.match(notes(read(id), true), /Waiting for your answer to Windows' prompt/);
  seen.ended({ notStarted: 'declined' });
  assert.equal(runCard(read(id), Date.now()).state, 'not-started');
  assert.match(notes(read(id)), /Not started: Windows' prompt [^\n]*declined or not answered/);
  const told = read(id).replies.filter((reply) => reply.event === 'command-ended');
  assert.equal(told.length, 1);
  assert.match(told[0].text, /^Not started: Windows' prompt/);
});

test('only a protected program may have rights', onWindows, (t) => {
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-rights-'));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
  const marked = (program) => runFields({ kind: 'question', title: 't', body: 'b', run: { ...RUN, program, admin: true } }, () => ({ program, args: [], takesLines: true })).run;
  const refused = (program) => assert.throws(() => marked(program), (err) => err instanceof DeckRefusal && /only a program in the Windows/.test(err.message), program);

  for (const program of [CMD, 'c:\\WINDOWS\\system32\\CMD.exe', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe']) {
    assert.deepEqual([marked(program).admin, marked(program).program], [true, program]);
  }
  const copy = path.join(own, 'Windows', 'System32', 'cmd.exe');
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.copyFileSync(CMD, copy);
  refused(copy);
  const { SystemRoot } = process.env;
  process.env.SystemRoot = path.join(own, 'Windows');
  t.after(() => (process.env.SystemRoot = SystemRoot));
  refused(copy);
  process.env.SystemRoot = SystemRoot;

  fs.symlinkSync('C:\\Windows\\System32', path.join(own, 'link'), 'junction');
  refused(path.join(own, 'link', 'cmd.exe'));
  refused('C:\\Windows\\..\\Windows\\System32\\cmd.exe');
  refused('C:\\Windows\\System32\\cmd.exe::$DATA');
  refused('C:\\Windows\\System32\\no-such-program.exe');
});

test("a program whose protection can't be told gets no rights", onWindows, (t) => {
  const marked = () => runFields({ kind: 'question', title: 't', body: 'b', run: { ...RUN, admin: true } }, () => ({ program: CMD, args: [], takesLines: true }));
  const { statSync } = fs;
  t.after(syncBuiltinESMExports);
  for (const [name, stand] of [
    ['mkdirSync', () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); }],
    ['statSync', (file, ...rest) => (file === CMD ? { mode: 0o100444 } : statSync(file, ...rest))],
  ]) {
    const mocked = t.mock.method(fs, name, stand);
    syncBuiltinESMExports();
    assert.throws(marked, /only a program in the Windows/, name);
    mocked.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(marked().run.admin, true);
});

test("a program in a part of Windows' folder anyone can write to gets no rights", onWindows, (t) => {
  if (/S-1-16-(12288|16384)/.test(execFileSync('C:\\Windows\\System32\\whoami.exe', ['/groups'], { encoding: 'utf8' }))) return t.skip('this account can change all of it');
  const folder = fs.mkdtempSync('C:\\Windows\\Temp\\pilot-rights-');
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const program = path.join(folder, 'own.exe');
  fs.copyFileSync(CMD, program);
  // Closed by its owner to everything but reading and deleting, so only the folder above it shows that the account can change it.
  const close = `[IO.Directory]::SetAccessControl('${folder}', $(($acl = [Security.AccessControl.DirectorySecurity]::new()).SetSecurityDescriptorSddlForm('D:P(A;OICI;0x1301a9;;;WD)', 'Access'); $acl))`;
  execFileSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', close]);
  assert.throws(() => fs.writeFileSync(path.join(folder, 'x'), ''), /EPERM/);
  assert.equal(fs.realpathSync.native(program), program);
  assert.throws(() => runFields({ kind: 'question', title: 't', body: 'b', run: { ...RUN, program, admin: true } }, () => ({ program, args: [], takesLines: true })), /only a program in the Windows/);
});

test('a marked card on macOS and Linux has Copy only', (t) => {
  tempDeck(t);
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', real));
  const item = postRun({ admin: true });
  for (const platform of ['darwin', 'linux']) {
    Object.defineProperty(process, 'platform', { ...real, value: platform });
    assert.equal(runCard(item, Date.now()).canRun, false);
    assert.match(notes(item), /not offered for administrator rights on macOS and Linux/);
    assert.equal(runCard({ ...item, run: RUN }, Date.now()).canRun, true, 'an unmarked one keeps Run');
    assert.throws(() => pressRun(item.id, printOf(item.run), { host: () => assert.fail('started') }), /only run from here on Windows/);
  }
});

test('the card says before the press whether Windows asks', onWindows, () => {
  const item = { kind: 'question', postedAt: new Date().toISOString(), run: { ...RUN, admin: true } };
  assert.match(notes(item, true), /Windows asks you for those rights/);
  assert.match(notes(item, false), /may not ask you on this computer/);
  assert.match(notes(item, undefined), /could not tell/);
  assert.doesNotMatch(notes({ ...item, run: RUN }, false), /rights|ask you/);
});

test('whether Windows asks is read from its own settings', onWindows, async () => {
  // This computer's own answers, each with one value changed.
  const real = {};
  for (const [program, args] of [['reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', '/reg:64']], ['whoami.exe', ['/groups']]]) {
    real[program] = execFileSync(`C:\\Windows\\System32\\${program}`, args, { encoding: 'utf8' });
  }
  const set = (name, value) => real['reg.exe'].replace(new RegExp(`(${name}\\s+REG_DWORD\\s+)0x\\w+`), `$1${value}`);
  const policy = (admin, lua) => set('ConsentPromptBehaviorAdmin', admin).replace(/(EnableLUA\s+REG_DWORD\s+)0x\w+/, `$1${lua}`);
  const level = (sid) => real['whoami.exe'].replace(/S-1-16-\d+/, sid);
  const asks = (said) => readAsking((file, args, options, done) => {
    const answer = said[path.win32.basename(file)];
    done(answer === undefined ? new Error('failed') : null, answer ?? '');
  });
  const usual = { 'reg.exe': policy('0x5', '0x1'), 'whoami.exe': level('S-1-16-8192') };
  assert.equal(await asks(usual), true);
  assert.equal(await asks({ ...usual, 'reg.exe': policy('0x0', '0x1') }), false);
  assert.equal(await asks({ ...usual, 'reg.exe': policy('0x5', '0x0') }), false);
  assert.equal(await asks({ ...usual, 'whoami.exe': level('S-1-16-12288') }), false);
  assert.equal(await asks({ 'reg.exe': usual['reg.exe'] }), undefined);
  assert.equal(typeof (await readAsking()), 'boolean', 'the real programs answer');
});
