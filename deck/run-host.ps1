# The Windows host of a command run from the deck (run-from-deck A6, A8). deck/run-host.mjs passes this text in its start
# arguments, after `$program` and `$line` and with the rest of what was asked filled in, so no file is read at a press. The host joins a job that ends with it, connects to the
# deck's pipe, starts the program and reports. The first byte it receives ends the command; so does the pipe closing.
$ErrorActionPreference = 'Stop'
$asked = '@ASKED@'.Split(',') | ForEach-Object { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_)) }
$rights = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$temp = $env:TMP, $env:TEMP
if ($rights) {
  # The compiler reads back files it wrote, so they go to a new folder only administrators can write. Its place comes from
  # Windows itself, and Add-Type from Windows' own modules: a program without rights can change the user's environment.
  $env:PSModulePath = "$PSHOME\Modules"
  $folder = [IO.Path]::Combine([IO.Path]::GetDirectoryName([Environment]::SystemDirectory), 'Temp', "pilot-run-$([guid]::NewGuid())")
  $only = [Security.AccessControl.DirectorySecurity]::new()
  $only.SetSecurityDescriptorSddlForm('O:BAD:PAI(A;OICI;FA;;;BA)(A;OICI;FA;;;SY)')
  [void][IO.Directory]::CreateDirectory($folder, $only)
  $env:TMP = $env:TEMP = $folder
}
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;

public static class PilotHost {
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateJobObject(IntPtr security, string name);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int kind, IntPtr info, int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, IntPtr info, int size, IntPtr used);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern bool TerminateJobObject(IntPtr job, uint code);
  [DllImport("kernel32.dll")] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool inside);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int rights, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

  static IntPtr job = IntPtr.Zero;
  static Stream pipe;
  static bool ending;
  static readonly object gate = new object();
  static readonly Thread[] readers = new Thread[2];

  static void EnterJob() {
    IntPtr made = CreateJobObject(IntPtr.Zero, null);
    int size = IntPtr.Size == 8 ? 144 : 112;
    IntPtr limits = Marshal.AllocHGlobal(size);
    for (int i = 0; i < size; i++) Marshal.WriteByte(limits, i, 0);
    Marshal.WriteInt32(limits, 16, 0x2000); // everything in the job ends when its last handle, this process's, closes
    if (!SetInformationJobObject(made, 9, limits, size) || !AssignProcessToJobObject(made, GetCurrentProcess()))
      throw new Exception("Windows did not let the command be held in a job (error " + Marshal.GetLastWin32Error() + ")");
    job = made;
  }

  /* The kernel ends the whole job, this process included. */
  static void Die() {
    if (job != IntPtr.Zero) TerminateJobObject(job, 1);
    Environment.Exit(1);
  }

  static void Say(string line) {
    byte[] bytes = Encoding.ASCII.GetBytes(line + "\n");
    try { lock (pipe) pipe.Write(bytes, 0, bytes.Length); } catch (IOException) { Die(); }
  }

  /* Ends all in the job but this process, and returns only once the kernel lists no other. */
  static void EndRest() {
    const int room = 4096;
    int self = Process.GetCurrentProcess().Id, size = 8 + room * IntPtr.Size;
    IntPtr list = Marshal.AllocHGlobal(size);
    for (int tries = 0; tries < 400; tries++) {
      Marshal.WriteInt64(list, 0);
      if (!QueryInformationJobObject(job, 3, list, size, IntPtr.Zero)) break;
      int others = 0;
      for (int i = 0; i < Marshal.ReadInt32(list, 4); i++) {
        int pid = (int)Marshal.ReadIntPtr(list, 8 + i * IntPtr.Size);
        if (pid == self) continue;
        others++;
        IntPtr process = OpenProcess(0x1001, false, pid);
        if (process == IntPtr.Zero) continue;
        bool inside;
        if (IsProcessInJob(process, job, out inside) && inside) TerminateProcess(process, 1);
        CloseHandle(process);
      }
      if (others == 0) return;
      Thread.Sleep(20);
    }
    Die();
  }

  static bool ClaimEnd() { lock (gate) { if (ending) return false; return ending = true; } }

  static void End(string code) {
    EndRest();
    foreach (Thread reader in readers) if (reader != null) reader.Join(2000);
    Say("end " + code);
    Die(); // PowerShell's own way out takes two seconds more
  }

  static void Listen() {
    int got = 0;
    try { got = pipe.Read(new byte[1], 0, 1); } catch (IOException) { }
    if (got == 0) Die();
    if (ClaimEnd()) End("-");
    // The command ended by itself and End is under way; only the pipe closing may still cut it short.
    Listen();
  }

  static Thread Send(string name, Stream from) {
    Thread thread = new Thread(delegate () {
      byte[] chunk = new byte[65536];
      int got;
      while ((got = from.Read(chunk, 0, chunk.Length)) > 0) Say(name + " " + Convert.ToBase64String(chunk, 0, got));
    });
    thread.Start();
    return thread;
  }

  public static void Run(string name, string word, string file, string line, string dir, string modules) {
    NamedPipeClientStream client = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous, TokenImpersonationLevel.Anonymous);
    client.Connect(10000);
    pipe = client;
    Say(word);
    Process command = null;
    try {
      EnterJob();
      new Thread(Listen).Start();
      Environment.SetEnvironmentVariable("PSModulePath", modules); // PowerShell changed its own; the command gets the caller's
      ProcessStartInfo start = new ProcessStartInfo(file, line);
      start.WorkingDirectory = dir;
      start.UseShellExecute = false;
      start.RedirectStandardInput = start.RedirectStandardOutput = start.RedirectStandardError = true;
      lock (gate) {
        if (!ending) {
          command = Process.Start(start);
          Say("ready");
          command.StandardInput.Close();
          readers[0] = Send("out", command.StandardOutput.BaseStream);
          readers[1] = Send("err", command.StandardError.BaseStream);
        }
      }
    } catch (Exception failure) {
      Say("no " + Convert.ToBase64String(Encoding.UTF8.GetBytes(failure.Message)));
      Die();
    }
    if (command != null) command.WaitForExit();
    if (command != null && ClaimEnd()) End(command.ExitCode.ToString());
    Thread.Sleep(Timeout.Infinite); // a stop came first, and ends this process
  }
}
'@
if ($rights) {
  $env:TMP, $env:TEMP = $temp
  try { [IO.Directory]::Delete($folder, $true) } catch { } # a file a virus scanner holds stays behind, writable by administrators alone
}
[PilotHost]::Run($asked[0], $asked[1], $program, $line, $asked[2], $asked[3])
