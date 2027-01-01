/**
 * Starts a command through this system's host and reports how it ended (run-from-deck A6-A8). The host holds the command
 * and all it starts, in a job on Windows and in a process group elsewhere, and ends them when this side's pipe closes: at
 * a Stop, or because the deck died. It proves itself with a word, then says `ready`, `out`/`err <base64>`, `end <code>` or
 * `no <why>`, a line each; off Windows the output comes straight from the command.
 *
 * No test starts a command with administrator rights, since only the user can answer Windows' prompt. After a change to
 * `launch`, `ASK` or run-host.ps1, have the user repeat deck/test/run-rights-proof.mjs.
 */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { StringDecoder } from 'node:string_decoder';
import { setTimeout as sleep } from 'node:timers/promises';

import { isWindows } from '../hooks/lib/platform.js';
import { argumentsFor, quoted } from './run-programs.mjs';
import { startProgram } from './starter.mjs';

/** Read when the deck starts, never at a press, so no file can be swapped in between (A7). */
const HOST = fs.readFileSync(new URL(isWindows() ? './run-host.ps1' : './run-host-posix.mjs', import.meta.url), 'utf8');
/** How long a Stop waits before it says it could not be confirmed; spec 7 allows 10 seconds. */
const STOP_MS = 9500;
/** How long output still on its way is waited for once all is ended: a program that left the group can hold it open. */
const DRAIN_MS = 1000;
/** The characters of output kept, the last ones. */
const KEEP = 256 * 1024;
/** Windows' own number for a prompt that was answered No, or not at all. */
const DECLINED = 1223;
/**
 * Asks Windows to start the PowerShell arguments on its input with administrator rights, and ends when that program has. An
 * ordinary PowerShell does it, since asking blocks until the prompt is answered.
 */
const ASK = `$start = [Diagnostics.ProcessStartInfo]::new("$PSHOME\\powershell.exe", [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))
$start.UseShellExecute = $true
$start.Verb = 'runas'
$start.WindowStyle = 'Hidden'
$start.WorkingDirectory = [Environment]::SystemDirectory
try { [Diagnostics.Process]::Start($start).WaitForExit() } catch {
  $why = $_.Exception.GetBaseException()
  if ($why.NativeErrorCode -eq ${DECLINED}) { exit ${DECLINED} }
  [Console]::Error.Write($why.Message)
  exit 1
}`;

/** Starts this system's host, told where to report and what to run. */
function launch({ program, args, text, dir, env, admin }, name, word) {
  if (admin && !isWindows()) throw new Error('administrator rights can only be asked for on Windows');
  const line = argumentsFor(program, args, text);
  if (!isWindows()) {
    const asked = JSON.stringify({ name, word, program, args: line, dir });
    return startProgram(process.execPath, ['--input-type=module', '-e', HOST, asked], { cwd: '/', env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  const modules = Object.entries(env).find(([key]) => key.toLowerCase() === 'psmodulepath')?.[1] ?? '';
  const asked = [path.win32.basename(name), word, dir, admin ? '' : modules].map((one) => Buffer.from(one).toString('base64')).join(',');
  const system32 = path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const powershell = path.win32.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // The command comes first and in plain text, and is what runs: the details of Windows' prompt show these arguments.
  const start = ['-NoProfile', '-NonInteractive', '-Command', `$program=${quoted(program)};$line=${quoted(line)};\n${HOST.replace('@ASKED@', asked)}`];
  if (!admin) return startProgram(powershell, start, { cwd: system32, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const input = Buffer.from(argumentsFor(powershell, start)).toString('base64');
  return startProgram(powershell, ['-NoProfile', '-NonInteractive', '-Command', ASK], { cwd: system32, env, stdio: 'pipe' }, input);
}

/** Signals the group `pid` led; false once the system knows no such group. */
function signalGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL');
    return true;
  } catch (err) {
    // macOS says EPERM of a group whose last members only wait to be cleared away.
    if (err.code === 'EPERM') return true;
    if (err.code === 'ESRCH') return false;
    throw err;
  }
}

/** Ends the group `pid` led, and answers only once there is no such group: a signal that was sent is not proof. */
async function endGroup(pid) {
  while (signalGroup(pid)) await sleep(50);
}

/**
 * Starts `program` with `text` as its command. `on.ready()` when it runs; `on.ended` at most once, with `{ code, output }`,
 * `code` null when it was stopped or its host was ended from outside, or `{ notStarted }` with why. `stop()` answers
 * `confirmed: true` only once nothing of the command is left, and `ended` has then fired. With `admin` Windows asks the user for
 * administrator rights first; `notStarted` is 'declined' when they say No or nothing. Windows gives such a command the user's
 * own environment, not `env`. `start` is for a test.
 */
export function startHost(spec, on, start = launch) {
  const word = randomUUID();
  const folder = isWindows() ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-run-'));
  const name = folder === null ? `\\\\.\\pipe\\pilot-run-${randomUUID()}` : path.join(folder, 'deck');
  let host;
  let link;
  let started = false;
  let stopping = false;
  let code; // undefined until the host says how the command ended; null for a stop
  let refusal = '';
  let output = '';
  let trouble = '';
  let proven = true; // false once a command ran and what became of it was not seen
  let asking = false; // true once Stop ended the program that asks, whose prompt can outlive it

  const taker = () => {
    const decoder = new StringDecoder('utf8');
    return (chunk) => {
      output += decoder.write(chunk);
      if (output.length > 2 * KEEP) output = output.slice(-KEEP);
    };
  };
  const take = { out: taker(), err: taker() };
  const hear = (line) => {
    const [kind, rest] = line.split(' ');
    if (kind === 'ready') {
      started = true;
      on.ready();
    } else if (kind === 'end') {
      code = rest === '-' ? null : Number(rest) >>> 0;
      if (isWindows()) link.destroy(); // which the host waits for
    } else if (kind === 'no') refusal = Buffer.from(rest, 'base64').toString();
    else take[kind]?.(Buffer.from(rest, 'base64'));
  };

  const server = net.createServer((socket) => {
    const ignore = () => {}; // 'close' follows
    socket.on('error', ignore);
    createInterface({ input: socket }).on('error', ignore).on('line', (line) => {
      if (socket === link) return hear(line);
      if (link !== undefined || line !== word) return void socket.destroy();
      link = socket;
      server.close();
      if (stopping) link.write('x');
    });
  });

  const endedNow = async () => {
    server.listen(name);
    await once(server, 'listening');
    if (stopping) return;
    host = start(spec, name, word);
    if (isWindows()) host.stdout.resume();
    else host.stdout.on('data', take.out);
    host.stderr.on('data', (chunk) => { trouble = (trouble + chunk).slice(0, 500); });
    const closed = once(host, 'close').catch(() => {}); // a host that could not start says so below
    await once(host, 'exit');
    if (!isWindows()) await endGroup(host.pid);
    if (spec.admin && host.exitCode === DECLINED) refusal = 'declined';
    proven = !isWindows() || !started || code !== undefined;
    await Promise.race([Promise.all([closed, link && !link.closed && once(link, 'close')]), sleep(DRAIN_MS)]);
  };
  const ended = endedNow().catch((err) => { refusal = err.message; }).then(() => {
    server.close();
    link?.destroy();
    link ??= null; // a host with rights can outlive the program that asked for it, and must not start anything now
    if (folder !== null) fs.rmSync(folder, { recursive: true, force: true });
    if (started) return on.ended({ code: code ?? null, output: output.toWellFormed() });
    if (asking) refusal ||= "it was stopped before it started. Windows' prompt may still be open: answer No.";
    const why = refusal || (stopping ? 'it was stopped before it started' : trouble.trim() || 'the program that starts commands ended early');
    return on.ended({ notStarted: why });
  });

  const stop = async () => {
    stopping = true;
    // Still at Windows' prompt. A Yes from now on finds no pipe, unless another of the user's programs made one of that name.
    if (isWindows() && spec.admin && !link) asking = host?.kill() === true;
    else if (isWindows()) link?.write('x');
    else if (host?.pid !== undefined && !host.over) signalGroup(host.pid);
    else host?.once('spawn', () => signalGroup(host.pid));
    const inTime = await Promise.race([ended.then(() => true), sleep(STOP_MS, false, { ref: false })]);
    if (!inTime && isWindows()) {
      // The last resort, too late to confirm: either has the kernel end the job.
      link?.destroy();
      host?.kill();
    }
    return { confirmed: inTime && proven && !asking };
  };
  return { stop };
}
