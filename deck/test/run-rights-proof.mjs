/**
 * S3 of run-from-deck, by hand: `node deck/test/run-rights-proof.mjs`, in a terminal, with the user there. It opens three
 * Windows administrator prompts, answered Yes, Yes, No, prints a line per check, then PROOF END, and ends by itself when nobody
 * answers. The suite's pattern matches this file, so it does nothing under a test runner, and asks for an Enter before each prompt.
 *
 * `--without-rights` rehearses it with no prompt: it runs a copy of the deck whose request for rights is taken out. That
 * shows the pipe, Stop and the swap, and nothing about administrator rights.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { processTable } from '../procs.mjs';

const REHEARSAL = process.argv.includes('--without-rights');
const refuse = (why, code) => {
  console.log(`rights proof: not run, ${why}`);
  process.exit(code);
};
if (process.env.NODE_TEST_CONTEXT || process.env.PILOT_GATE_SLOT) refuse('a test runner started it', 0);
if (process.platform !== 'win32') refuse('it is for Windows', 1);
if (!REHEARSAL && !(process.stdin.isTTY && process.stdout.isTTY)) refuse('it needs a person at a terminal', 1);
if (execFileSync('C:\\Windows\\System32\\whoami.exe', ['/groups'], { encoding: 'utf8', windowsHide: true }).includes('S-1-16-12288')) refuse('this terminal has administrator rights already, so Windows would not ask: open an ordinary one', 1);

/** Windows takes its prompt away after 2 minutes; this is past that. */
const PROMPT_MS = 150_000;
const ANSWER_MS = 120_000;
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const place = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-rights-proof-'));
const log = path.join(os.tmpdir(), `pilot-rights-proof-${Date.now()}.txt`);
const file = (name) => path.join(place, name);
const exists = (name) => fs.existsSync(file(name));
let failed = 0;

function say(line = '') {
  console.log(line);
  fs.appendFileSync(log, `${line}\n`);
}
function check(name, ok, seen) {
  if (!ok) failed += 1;
  say(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${seen}`);
}

/** What the user types; null when nobody does in time. */
async function ask(question) {
  if (REHEARSAL) return '';
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await lines.question(`${question} `, { signal: AbortSignal.timeout(ANSWER_MS) });
    fs.appendFileSync(log, `${question} ${answer}\n`);
    return answer;
  } catch {
    say('(no answer)');
    return null;
  } finally {
    lines.close();
  }
}

/** Says what the next prompt needs; false when nobody is there to start it. */
async function ready(number, answer, look) {
  say();
  say(`=== PROMPT ${number} OF 3: ANSWER ${answer} ===`);
  for (const line of look) say(`  ${line}`);
  say('  No prompt within 10 seconds? Click the flashing shield on the taskbar.');
  return (await ask(`Press Enter to open prompt ${number}.`)) !== null;
}

/** The deck's own code, copied, so the swap changes no file of the checkout; `change` edits the copy's request for rights. */
async function deckCopy(name, change = (text) => text) {
  for (const dir of ['deck', 'hooks', 'scripts', 'package.json']) {
    fs.cpSync(path.join(ROOT, dir), file(path.join(name, dir)), { recursive: true, filter: (from) => !/[\\/](node_modules|rune|test)$/.test(from) });
  }
  const host = file(path.join(name, 'deck', 'run-host.mjs'));
  const text = change(fs.readFileSync(host, 'utf8'));
  if (REHEARSAL && /runas/i.test(text)) throw new Error('the rehearsal copy still asks for rights');
  fs.writeFileSync(host, text);
  const { startHost } = await import(pathToFileURL(host).href);
  const { programFor } = await import(pathToFileURL(file(path.join(name, 'deck', 'run-programs.mjs'))).href);
  const run = (command, admin = true) => {
    const said = [];
    let host;
    const ended = new Promise((resolve) => {
      host = startHost(
        { ...programFor({ program: 'powershell' }), text: command, dir: place, env: { ...process.env }, admin },
        { ready: () => said.push('ready'), ended: (how) => { said.push(how); resolve(how); } },
      );
    });
    const inTime = async () => {
      const how = await Promise.race([ended, sleep(PROMPT_MS, null, { ref: false })]);
      if (how === null) await host.stop();
      return how ?? { notStarted: 'nothing came back in time' };
    };
    return { said, inTime, stop: () => host.stop() };
  };
  return { run, script: file(path.join(name, 'deck', 'run-host.ps1')), module: host };
}

const pipes = () => fs.readdirSync('\\\\.\\pipe\\').filter((name) => name.startsWith('pilot-run-'));

/** Another program that takes the pipe before the host can: one connection with a wrong word, one that says nothing. */
async function takePipe(before) {
  let name;
  for (const until = Date.now() + 10_000; name === undefined && Date.now() < until; await sleep(5)) name = pipes().find((one) => !before.includes(one));
  if (name === undefined) throw new Error('the pipe never appeared');
  const code = `const net = require('node:net'); let open = 0;
    for (const word of ['wrong\\n', '']) net.connect('\\\\\\\\.\\\\pipe\\\\' + process.argv[1], function () { this.write(word); if (++open === 2) console.log('both'); }).on('data', (got) => console.log('got ' + got.length)).on('error', () => {});`;
  const other = spawn(process.execPath, ['-e', code, name], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const thief = { at: Infinity, heard: '', end: () => other.kill() };
  other.stdout.on('data', (chunk) => {
    thief.heard += chunk;
    if (thief.heard.includes('both')) thief.at = Math.min(thief.at, Date.now());
  });
  return thief;
}

const first = [
  "'PILOT PROOF ONE'",
  '(C:\\Windows\\System32\\whoami.exe /groups | Select-String -SimpleMatch S-1-16-).Line',
  '"pids $PID $((Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId)"',
  '"folders left $(@(Get-ChildItem C:\\Windows\\Temp\\pilot-run-* -ErrorAction SilentlyContinue).Count)"',
  'cmd /c exit 7',
].join('; ');
// It ends by itself after 90 seconds, since nothing here could end a program with rights that a failed Stop left.
const second = [
  "'PILOT PROOF TWO'",
  "$child = Start-Process powershell -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile', '-Command', 'Start-Sleep 90'",
  '$host1 = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId',
  `"$PID $($child.Id) $host1 end" | Set-Content '${file('pids.txt')}'`,
  'Start-Sleep 90',
].join('; ');
const third = (name) => `'PILOT PROOF THREE' | Set-Content '${file(name)}'`;
/** The same, as long as a card may hold (4,000 characters), in the character that grows most on the way. */
const longest = (name) => `${third(name)} #`.padEnd(4000, '"');

/** Prompt 1: output and an exit code come back. False when it was not accepted. */
async function outputAcross({ run }) {
  const compiled = [];
  const watcher = fs.watch(os.tmpdir(), (_, name) => { if (name?.endsWith('.cmdline')) compiled.push(name); });
  const how = await run(first).inTime();
  watcher.close();
  if (how.notStarted) {
    check('1 output', false, `it did not start: ${how.notStarted}`);
    return null;
  }
  say(`  output: ${how.output.trim().replace(/\s*\r?\n\s*/g, ' | ')}`);
  check('1 output', how.output.includes('PILOT PROOF ONE'), 'the command\'s own text came back');
  if (!REHEARSAL) check('1 rights', how.output.includes('S-1-16-12288'), 'S-1-16-12288 in the output is Windows\' mark for administrator rights');
  check('1 exit code', how.code === 7, `${how.code}, expected 7`);
  if (REHEARSAL) check('control: the watch sees a compile without rights', compiled.length > 0, `${compiled.length} compiler files in the user's own folder`);
  else {
    check('4 compiler files', compiled.length === 0, `${compiled.length} in the user's own folder, expected 0`);
    check('4 compiler folder', how.output.includes('folders left 0'), 'none left in Windows\' own folder');
  }
  return /pids (\d+) (\d+)/.exec(how.output)?.slice(1).map(Number) ?? [];
}

/** Prompt 2: the script file is changed and the pipe taken before the Yes; then Stop. Answers the pids it saw. */
async function swapAndStop({ run, script }) {
  const before = pipes();
  const going = run(second);
  fs.writeFileSync(script, `Set-Content '${file('swapped.txt')}' swapped`);
  const thief = await takePipe(before);
  const early = going.inTime();
  let started = 0;
  let pids;
  while (pids === undefined && (await Promise.race([early.then(() => false), sleep(200, true)]))) {
    if (!started && going.said[0] === 'ready') started = Date.now();
    if (exists('pids.txt')) pids = /^\W*(\d+) (\d+) (\d+) end/.exec(fs.readFileSync(file('pids.txt'), 'utf8'))?.slice(1).map(Number);
  }
  if (pids === undefined) {
    const how = await early;
    thief.end();
    check('1 Stop', false, `there was nothing to stop: ${how.notStarted ?? `it ended early with ${how.code}: ${how.output}`}`);
    return [];
  }
  const rows = () => processTable().filter((row) => pids.includes(row.pid)).map((row) => `${row.pid} ${row.name}`);
  const running = rows();
  say(`  before Stop: ${running.join(', ')} (the command, its hidden child, the host)`);
  const from = Date.now();
  const stopped = await going.stop();
  const took = Date.now() - from;
  let left = rows();
  while (left.length > 0 && Date.now() - from < 10_000) left = rows();
  const how = await early;
  thief.end();
  say(`  after Stop: ${left.join(', ') || 'none of them'}`);
  check('1 all ran', running.length === 3, `${running.length} of 3 in the process list`);
  check('1 Stop', left.length === 0, `${left.length} left, looked at within ${((Date.now() - from) / 1000).toFixed(1)} s`);
  check('1 Stop is confirmed', stopped.confirmed && how.code === null, `confirmed ${stopped.confirmed} after ${took} ms, code ${how.code}`);
  check('1 output before a Stop', how.output?.includes('PILOT PROOF TWO'), 'kept');
  check('4 the pipe was taken first', thief.at < started, `the other program held it ${started - thief.at} ms before the command started`);
  check('4 the other program', !thief.heard.includes('got'), thief.heard.includes('got') ? 'it was sent something' : 'it was sent nothing');
  check('4 the changed script', !exists('swapped.txt'), exists('swapped.txt') ? 'IT RAN' : 'it did not run; the pressed command did');
  return pids;
}

/** Prompt 3: No runs nothing. The longest command first; a shorter one if Windows will not ask about that. */
async function declined({ run }) {
  let going = run(longest('declined.txt'));
  let how = await going.inTime();
  if (how.notStarted && how.notStarted !== 'declined') {
    check('2 the longest command', false, `Windows did not ask about it: ${how.notStarted}`);
    if (!(await ready(3, 'NO', ['The same again, with a shorter command.']))) return;
    going = run(third('declined.txt'));
    how = await going.inTime();
  }
  await sleep(5000);
  // Windows gives the same answer for a prompt nobody saw.
  const pressed = REHEARSAL || /^\s*y/i.test((await ask('2 Did you press No yourself (yes / no)?')) ?? '');
  check('2 declined', pressed && going.said.length === 1 && how.notStarted === 'declined', `${JSON.stringify(how.notStarted ?? how)}, No pressed by the user: ${REHEARSAL ? 'not asked' : pressed}`);
  check('2 nothing ran', !exists('declined.txt'), exists('declined.txt') ? 'the file is there' : 'its file is absent 5 seconds later');
}

/** Every step in order; true when none was left out. */
async function proof() {
  const open = (text) => text.replaceAll("'runas'", "'open'");
  const deck = await deckCopy('deck', REHEARSAL ? open : undefined);
  const old = new Set(processTable().map((row) => row.pid));
  say(REHEARSAL ? 'REHEARSAL: no prompt and no rights. Not evidence for behaviours 1 and 2.' : 'Three Windows prompts follow: Yes, Yes, No. You need about 5 minutes. Ctrl+C ends everything.');

  const details = 'Before you answer, click "Show more details" and look for the words PILOT PROOF';
  if (!(await ready(1, 'YES', [`${details} ONE.`, 'Note the program name and the publisher it shows.']))) return;
  const one = await outputAcross(deck);
  if (one === null) return;
  await ask('3 What program name and publisher did the prompt show?');
  await ask('3 What did "Show more details" show? Could you read PILOT PROOF ONE there (yes / no / only by scrolling)?');
  await ask('3 Did the prompt come up by itself, or did you click the taskbar?');

  if (!(await ready(2, 'YES', [`${details} TWO.`, 'While it is open, this proof changes the script file and takes the pipe.']))) return;
  const two = await swapAndStop(deck);
  if (REHEARSAL) {
    const again = await import(`${pathToFileURL(deck.module).href}?again`);
    await new Promise((ended) => { again.startHost({ program: process.execPath, args: ['-v'], dir: place, env: process.env }, { ready() {}, ended }); });
    check('control: the changed script, once read, runs', exists('swapped.txt'), 'a deck started after the change');
    await deck.run(longest('longest.txt')).inTime();
    check('control: the longest command arrives', exists('longest.txt'), '4,000 characters');
  }

  const last = REHEARSAL ? await deckCopy('no', (text) => open(text).replace('try { [Diag', 'try { throw [ComponentModel.Win32Exception]::new(1223); [Diag')) : deck;
  if (!(await ready(3, 'NO', ['Press No. Its details are long on purpose; you need not open them.']))) return;
  await declined(last);

  // The command line of a program with rights cannot be read from here, so an empty one marks it.
  const left = processTable().filter((row) => [...one, ...two].includes(row.pid) || (!old.has(row.pid) && row.name === 'powershell.exe' && row.command === ''));
  check('nothing left', left.length === 0, left.map((row) => `${row.pid} ${row.name}`).join(', ') || 'no program of this proof runs, with or without rights');
  return true;
}

try {
  if (!(await proof())) check('the whole proof', false, 'it stopped early, so what has no line above was not tried');
} catch (err) {
  check('the proof itself', false, err.stack);
}
fs.rmSync(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
say();
say(`${failed} failed. This text is also in ${log}`);
say('PROOF END');
process.exit(failed ? 1 : 0);
