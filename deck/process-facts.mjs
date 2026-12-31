/**
 * What the system itself says of a process, and its stop on that proof (stop-dev-servers L3, L4): the TCP ports it
 * listens on, its working folder, whether Claude Code's mark is in its environment, and its exact start. Synchronous,
 * so the deck runs it through `offMain`. The environment is read for the mark alone: no other value leaves the reader.
 * What a system refuses to say is absent, never guessed; a reader that fails as a whole throws.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { hostPlatform } from '../hooks/lib/platform.js';

const MARK = 'CLAUDECODE=1';
const READ_TIMEOUT_MS = 30_000;
const SYSTEM32 = path.win32.join(process.env.SystemRoot ?? 'C:/Windows', 'System32');
/** By absolute path, as `procs.mjs` does: a bare name is searched for in the current directory first. */
const POWERSHELL = path.win32.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const NETSTAT = path.win32.join(SYSTEM32, 'netstat.exe');
const PERL = '/usr/bin/perl';
const LSOF = '/usr/sbin/lsof';

const defaultRun = (cmd, args, env = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: READ_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });

const isPid = (pid) => Number.isSafeInteger(pid) && pid > 0;

/**
 * The Windows reader and stop. A 32-bit process keeps its folder elsewhere, so it is not read. Times are microseconds
 * since 1970, which a number holds exactly. `End` checks the start and stops through one handle, so the pid cannot be
 * another process's between them (L4). No double quote may stand in it: PowerShell is handed it as an argument.
 */
const WINDOWS_CODE = String.raw`
using System; using System.ComponentModel; using System.Runtime.InteropServices; using System.Text;
public static class PilotFacts {
  [DllImport(''kernel32.dll'', SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport(''kernel32.dll'')] static extern bool CloseHandle(IntPtr h);
  [DllImport(''kernel32.dll'', SetLastError = true)] static extern bool GetProcessTimes(IntPtr h, out long start, out long exit, out long kernel, out long user);
  [DllImport(''kernel32.dll'', SetLastError = true)] static extern bool TerminateProcess(IntPtr h, uint code);
  [DllImport(''kernel32.dll'')] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport(''kernel32.dll'', SetLastError = true)] static extern bool IsWow64Process(IntPtr h, out bool wow);
  [DllImport(''kernel32.dll'', SetLastError = true)] static extern bool ReadProcessMemory(IntPtr h, IntPtr at, byte[] into, IntPtr size, out IntPtr read);
  [DllImport(''ntdll.dll'')] static extern int NtQueryInformationProcess(IntPtr h, int kind, IntPtr[] into, int size, out int length);
  static byte[] Read(IntPtr h, long at, int size) {
    byte[] into = new byte[size]; IntPtr read;
    if (!ReadProcessMemory(h, new IntPtr(at), into, new IntPtr(size), out read) || read.ToInt64() != size) throw new Win32Exception();
    return into;
  }
  static long Start(IntPtr h) {
    long start, exit, kernel, user;
    if (!GetProcessTimes(h, out start, out exit, out kernel, out user)) throw new Win32Exception();
    return (start - 116444736000000000L) / 10;
  }
  public static object[] Facts(int pid, string mark) {
    if (IntPtr.Size != 8) throw new PlatformNotSupportedException(''64-bit PowerShell is needed'');
    IntPtr h = OpenProcess(0x410, false, pid);
    if (h == IntPtr.Zero) return null;
    try {
      bool wow; IntPtr[] basic = new IntPtr[6]; int length;
      if (!IsWow64Process(h, out wow) || wow || NtQueryInformationProcess(h, 0, basic, 48, out length) != 0) return null;
      long block = BitConverter.ToInt64(Read(h, basic[1].ToInt64() + 0x20, 8), 0);
      byte[] head = Read(h, block, 0x3F8);
      string dir = Encoding.Unicode.GetString(Read(h, BitConverter.ToInt64(head, 0x40), BitConverter.ToUInt16(head, 0x38)));
      long size = BitConverter.ToInt64(head, 0x3F0);
      if (dir.Length == 0 || size <= 0 || size > 16777216) return null;
      string env = Encoding.Unicode.GetString(Read(h, BitConverter.ToInt64(head, 0x80), (int)size));
      return new object[] { dir, Array.IndexOf(env.Split((char)0), mark) >= 0, Start(h) };
    } catch (Win32Exception) { return null; } finally { CloseHandle(h); }
  }
  public static string End(int pid, long started) {
    IntPtr h = OpenProcess(0x101001, false, pid);
    if (h == IntPtr.Zero) { int code = Marshal.GetLastWin32Error(); return code == 87 ? ''gone'' : new Win32Exception(code).Message; }
    try {
      if (Start(h) != started || WaitForSingleObject(h, 0) == 0) return ''gone'';
      if (TerminateProcess(h, 1)) return ''ended'';
      int code = Marshal.GetLastWin32Error();
      // One already ending, as a child of node goes with it, refuses a second stop until it is gone.
      return WaitForSingleObject(h, 1000) == 0 ? ''gone'' : new Win32Exception(code).Message;
    } catch (Win32Exception e) { return e.Message; } finally { CloseHandle(h); }
  }
}`;

/** `rows` as `script` answers them through `WINDOWS_CODE`, one PowerShell for all. */
function askWindows(run, script) {
  const all = [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    // Single-quoted C#, its strings opened by '' here and by a real quote once inside.
    `Add-Type -TypeDefinition ('${WINDOWS_CODE.replaceAll("''", '~~')}'.Replace('~~', [string][char]34))`,
    `ConvertTo-Json -Compress -InputObject @(${script})`,
  ].join('\n');
  return JSON.parse(run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', all]).replace(/^﻿/, '').trim() || '[]');
}

function windowsFacts(pids, run) {
  const rows = askWindows(run, `foreach ($id in ${pids.join(',')}) { $f = [PilotFacts]::Facts($id, '${MARK}'); if ($f) { [pscustomobject]@{ pid = $id; dir = $f[0]; byAgent = $f[1]; started = $f[2] } } }`);
  // The system ends a folder in `\`, which only a drive's root needs.
  return rows.map(({ pid, dir, byAgent, started }) => [pid, { dir: /^[A-Za-z]:\\$/.test(dir) ? dir : dir.replace(/\\$/, ''), byAgent, started }]);
}

/** A Linux process's start in clock ticks since boot, field 22; the name before it may hold spaces and brackets. */
const linuxStart = (pid) => {
  const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
  return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
};

const linuxFacts = (pids) =>
  pids.flatMap((pid) => {
    try {
      const started = linuxStart(pid);
      const link = fs.readlinkSync(`/proc/${pid}/cwd`);
      const byAgent = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(MARK);
      const dir = fs.existsSync(link) ? link : link.replace(/ \(deleted\)$/, ''); // what Linux adds to a removed folder
      return linuxStart(pid) === started ? [[pid, { dir, byAgent, started }]] : [];
    } catch {
      return []; // gone, or another user's
    }
  });

/** What `lsof` prints: it exits 1 when a pid it was asked for is gone, with the others' rows printed. */
function printed(run, cmd, args, env) {
  try {
    return run(cmd, args, env);
  } catch (err) {
    if (err?.status === 1 && typeof err.stdout === 'string' && !String(err.stderr ?? '').trim()) return err.stdout;
    throw err;
  }
}

/**
 * The macOS reader, by the system's own perl: `sysctl` (call 202) answers a process's start in microseconds
 * (KERN_PROC_PID, a 648-byte row that opens with it) and its arguments and environment each ended by a NUL
 * (KERN_PROCARGS2: how many arguments, the program's path, padding, the arguments, the environment, the system's own
 * strings), so the mark's text inside an argument or a value is never the mark. Prints `<pid> <start>`, and with a
 * mark given its `1` or `0`, or nothing for a process whose environment macOS hides.
 */
const DARWIN_CODE = String.raw`
use strict; use warnings;
my ($mark, @pids) = @ARGV;
sub ask {
  my ($size, @name) = @_;
  my $name = pack('i*', @name); my $into = "\0" x $size; my $length = pack('Q', $size);
  return syscall(202, $name, scalar(@name), $into, $length, 0, 0) == 0 ? substr($into, 0, unpack('Q', $length)) : '';
}
sub start {
  my $row = ask(648, 1, 14, 1, $_[0]);
  return length($row) == 648 ? sprintf('%d', unpack('q', $row) * 1000000 + unpack('x8 l', $row)) : '';
}
for my $pid (@pids) {
  my $start = start($pid);
  next if $start eq '';
  if ($mark ne '') {
    my $all = ask(1048576, 1, 49, $pid);
    next if length($all) < 4;
    my $count = unpack('i', $all);
    my $text = substr($all, 4);
    $text =~ s/^[^\0]*\0+//;
    my @strings = split(/\0/, $text);
    splice(@strings, 0, $count);
    next if !grep { length } @strings or start($pid) ne $start;
    $start .= (grep { $_ eq $mark } @strings) ? ' 1' : ' 0';
  }
  print "$pid $start\n";
}`;

/** `pids`' rows from `DARWIN_CODE`, numbers all: `[pid, start]`, and 1 or 0 for `mark` when one is given. */
const darwinRows = (pids, run, mark = '') =>
  run(PERL, ['-e', DARWIN_CODE, mark, ...pids.map(String)], { LC_ALL: 'C', PERL5OPT: '', PERL5LIB: '' }).split('\n').filter(Boolean).map((line) => line.split(' ').map(Number));

/** `lsof -F` output as pid → its `n` lines. */
function lsofNames(output) {
  const found = new Map();
  let names;
  for (const line of output.split('\n')) {
    if (line[0] === 'p') found.set(Number(line.slice(1)), (names = []));
    else if (line[0] === 'n') names?.push(line.slice(1));
  }
  return found;
}

function darwinFacts(pids, run) {
  // The starts first: a pid reused before its folder is read keeps the old start, and is then never ended.
  const rows = darwinRows(pids, run, MARK);
  const dirs = lsofNames(printed(run, LSOF, ['-a', '-w', '-d', 'cwd', '-Fn', '-p', pids.join(',')], { LC_ALL: 'en_US.UTF-8' }));
  return rows.flatMap(([pid, started, marked]) => {
    const [dir] = dirs.get(pid) ?? [];
    return dir ? [[pid, { dir, byAgent: marked === 1, started }]] : [];
  });
}

/** Each of `pids`' folder, mark and start; a pid the system will not answer for is absent. */
export function processFacts(pids, { platform = hostPlatform(), run = defaultRun } = {}) {
  const asked = [...new Set(pids)].filter(isPid);
  if (asked.length === 0) return new Map();
  if (platform === 'win32') return new Map(windowsFacts(asked, run));
  return new Map(platform === 'darwin' ? darwinFacts(asked, run) : linuxFacts(asked));
}

/** `netstat -ano`: a listener's foreign port is 0. The state word is translated, so it is never matched. */
const windowsPorts = (output) =>
  output.split(/\r?\n/).flatMap((line) => {
    const row = /^\s*TCP\s+\S*:(\d+)\s+\S*:0\s.*\s(\d+)\s*$/.exec(line);
    return row ? [[Number(row[2]), Number(row[1])]] : [];
  });

/** Linux names a listener by its socket's inode, and a process by the sockets it holds; one process may hold another's. */
function linuxPorts() {
  const portOf = new Map();
  for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
    if (file.endsWith('6') && !fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split('\n').slice(1)) {
      const cells = line.trim().split(/\s+/);
      if (cells[3] === '0A') portOf.set(`socket:[${cells[9]}]`, Number.parseInt(cells[1].split(':').at(-1), 16));
    }
  }
  const found = [];
  for (const pid of fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    let fds = [];
    try {
      fds = fs.readdirSync(`/proc/${pid}/fd`);
    } catch {
      continue; // gone, or another user's
    }
    for (const fd of fds) {
      try {
        const port = portOf.get(fs.readlinkSync(`/proc/${pid}/fd/${fd}`));
        if (port !== undefined) found.push([Number(pid), port]);
      } catch {
        // closed since the list
      }
    }
  }
  return found;
}

/** The TCP ports each process listens on, pid → ports, lowest first. Throws when the system's list cannot be read. */
export function listeningPorts({ platform = hostPlatform(), run = defaultRun } = {}) {
  let pairs;
  if (platform === 'win32') {
    pairs = windowsPorts(run(NETSTAT, ['-ano']));
    if (pairs.length === 0) throw new Error('netstat named no listener'); // Windows always has its own
  } else if (platform === 'darwin') {
    const names = lsofNames(printed(run, LSOF, ['-nP', '-w', '-iTCP', '-sTCP:LISTEN', '-Fn'], { LC_ALL: 'en_US.UTF-8' }));
    pairs = [...names].flatMap(([pid, addresses]) => addresses.map((address) => [pid, Number(address.slice(address.lastIndexOf(':') + 1))]));
  } else pairs = linuxPorts();
  const ports = new Map();
  for (const [pid, port] of pairs) if (!ports.get(pid)?.includes(port)) ports.set(pid, [...(ports.get(pid) ?? []), port].sort((a, b) => a - b));
  return ports;
}

/** A POSIX stop: the start is read again right before the signal. SIGKILL, since one that ignored a softer one would be left with nobody looking. */
function endPosix({ pid, started }, platform, run) {
  let now;
  try {
    now = platform === 'darwin' ? darwinRows([pid], run)[0]?.[1] : linuxStart(pid);
  } catch (err) {
    if (platform !== 'darwin' && err?.code === 'ENOENT') return 'gone';
    return String(err?.message ?? err).split('\n')[0];
  }
  if (now !== started) return 'gone';
  try {
    process.kill(pid, 'SIGKILL');
    return 'ended';
  } catch (err) {
    return err?.code === 'ESRCH' ? 'gone' : err.message;
  }
}

/**
 * Ends each of `rows` in order, alone, and only while the process of that pid still has that start (L4): `'ended'`,
 * `'gone'` when it has another or there is none, else the system's reason.
 */
export function endProcesses(rows, { platform = hostPlatform(), run = defaultRun } = {}) {
  const asked = rows.filter(({ pid, started }) => isPid(pid) && Number.isSafeInteger(started));
  if (asked.length === 0) return new Map();
  if (platform !== 'win32') return new Map(asked.map((row) => [row.pid, endPosix(row, platform, run)]));
  const answers = askWindows(run, asked.map(({ pid, started }) => `[pscustomobject]@{ pid = ${pid}; how = [PilotFacts]::End(${pid}, ${started}) }`).join('; '));
  return new Map(answers.map(({ pid, how }) => [pid, how.trim()]));
}
