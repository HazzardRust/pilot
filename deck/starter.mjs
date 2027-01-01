/**
 * The one way the deck starts a program (usage-limit-wait L5, A9): one helper thread does the starting, so
 * no page waits while Windows scans the program. The thread is made at the first start, and holds the process open
 * only while something it started runs, as a child of `node:child_process` does. Once nothing it started runs, it
 * ends: an idle deck has no room for its 3 to 9 MB.
 *
 * A thread that dies takes its exit notices with it: a start it had not answered fails, and what already runs is
 * watched by its pid until it is gone. The next start makes a new thread.
 */
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough, finished } from 'node:stream';
import { SHARE_ENV, Worker } from 'node:worker_threads';

import { isWindows } from '../hooks/lib/platform.js';
import { mark } from './hold-log.mjs';
import { isRunning } from './liveness.mjs';

const WORKER_ENTRY = new URL('./starter-worker.mjs', import.meta.url);
/** How often a program whose thread is gone is looked at. */
const WATCH_MS = 1000;
/** How long the thread outlasts the last program it started, so starts close together share one. */
const LINGER_MS = 1000;

/** The live helper thread and the programs it answers for, by id; null until a start needs one. */
let helper = null;
let lastId = 0;

/** One program: what `spawn` answers, less what no caller of the deck's uses. No pid until 'spawn'. */
class Program extends EventEmitter {
  pid = undefined;
  exitCode = null;
  signalCode = null;
  /** True once it ended, its code known or not: its pid may be another program's by then. */
  over = false;
  #wanted = null;

  /** Signals the pid from here, so it works while the deck closes; asked before there is a pid, it is sent when there is one. */
  kill(signal = 'SIGTERM') {
    if (this.over) return false;
    if (this.pid === undefined) {
      this.#wanted = signal;
      return true;
    }
    try {
      process.kill(this.pid, signal);
      return true;
    } catch {
      return false; // it has gone, or is not ours to stop
    }
  }

  /** The helper has started it. */
  begin(pid) {
    this.pid = pid;
    if (this.#wanted !== null) this.kill(this.#wanted);
    this.emit('spawn');
  }

  /** It has ended; both are null when only its pid could tell. */
  exited(code, signal) {
    this.over = true;
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }

  /** Emits 'close' once each output has been read to its end, or thrown away when nobody reads it. */
  end(code, signal) {
    const open = [this.stdout, this.stderr].filter(Boolean);
    let left = open.length;
    const closed = () => this.emit('close', code, signal);
    if (left === 0) return void closed();
    for (const stream of open) {
      finished(stream, () => {
        left -= 1;
        if (left === 0) closed();
      });
      stream.end();
      if (stream.readableFlowing === null && stream.listenerCount('readable') === 0) stream.resume();
    }
  }
}

const closeAll = (fds) => {
  for (const fd of fds) {
    try {
      fs.closeSync(fd);
    } catch (err) {
      console.error('[deck] a file handed to a program could not be closed:', err.message);
    }
  }
};

/** Ends a helper that stays unused. It is let go of first, so no start is handed to a thread on its way out. */
function retireSoon(made) {
  made.linger = setTimeout(() => {
    if (helper !== made) return; // it died meanwhile
    helper = null;
    void made.worker.terminate();
  }, LINGER_MS).unref();
}

/** What the helper said of one program, passed on as `child_process` would. */
function hear(made, { id, event, ...said }) {
  const { programs, worker } = made;
  const entry = programs.get(id);
  if (entry === undefined) return;
  const { program, name } = entry;
  mark(`program:${event}`);
  if (event === 'spawn' || event === 'error') closeAll(entry.fds.splice(0));
  if (event === 'close') {
    programs.delete(id);
    if (programs.size === 0) {
      worker.unref();
      retireSoon(made);
    }
  }
  switch (event) {
    case 'spawn':
      return program.begin(said.pid);
    case 'output':
      return void program[said.name].write(said.chunk);
    case 'unread':
      return console.error(`[deck] ${name} did not take its input:`, said.error.message);
    case 'error':
      return void program.emit('error', Object.assign(new Error(said.error.message), said.error));
    case 'exit':
      return program.exited(said.code, said.signal);
    default:
      return program.end(said.code, said.signal);
  }
}

/** Whether `pid` has yet to end. Off Windows one that ended stays listed until its parent asks after it, which the lost thread never will. */
async function hasYetToEnd(pid) {
  if (!isRunning(pid)) return false;
  if (isWindows()) return true;
  return new Promise((resolve) => {
    const ps = startProgram('ps', ['-o', 'stat=', '-p', String(pid)], { stdio: ['ignore', 'pipe', 'ignore'] });
    let state = '';
    ps.stdout.on('data', (chunk) => { state += chunk; });
    ps.on('error', () => resolve(true));
    ps.on('close', () => resolve(state.trim() !== '' && !state.trim().startsWith('Z')));
  });
}

/** Looks at a program nobody hears of any more until it is gone; how it ended is not known. */
function watch(program) {
  setTimeout(async () => {
    if (await hasYetToEnd(program.pid)) return void watch(program);
    program.exited(null, null);
    program.end(null, null);
  }, WATCH_MS);
}

/** The helper thread is gone: fail what it had not answered, and watch what runs. */
function lost({ programs }, why) {
  console.error(`[deck] the helper thread that starts programs ended (${why}); the next start makes a new one, and what it had started is watched by pid`);
  for (const { program, fds } of programs.values()) {
    closeAll(fds.splice(0));
    if (program.pid !== undefined && !program.over) {
      watch(program);
      continue;
    }
    if (program.pid === undefined) program.emit('error', new Error('the helper thread ended before it answered the start'));
    program.end(program.exitCode, program.signalCode);
  }
}

function makeHelper() {
  const worker = new Worker(WORKER_ENTRY, { env: SHARE_ENV });
  const made = { worker, programs: new Map(), linger: undefined };
  let why = 'no reason given';
  worker.on('message', (said) => hear(made, said));
  worker.on('error', (err) => { why = err.message; });
  worker.on('exit', () => {
    if (helper !== made) return; // retired, with nothing left to answer for
    helper = null;
    lost(made, why);
  });
  return made;
}

/**
 * Start `cmd` as `spawn(cmd, args, options)` would, on the helper thread, with `input` on its stdin. Answers at once:
 * the pid comes with 'spawn', a program that cannot start with 'error'. The file descriptors in `options.stdio` are the
 * starter's from here, and closed once the start is answered. Throws only on what cannot be handed to a thread.
 */
export function startProgram(cmd, args, options = {}, input = undefined) {
  const stdio = Array.isArray(options.stdio) ? options.stdio : Array(3).fill(options.stdio ?? 'pipe');
  const fds = [...new Set(stdio.filter((one) => Number.isInteger(one) && one > 2))];
  const program = new Program();
  for (const [at, name] of [[1, 'stdout'], [2, 'stderr']]) if ((stdio[at] ?? 'pipe') === 'pipe') program[name] = new PassThrough();
  const id = (lastId += 1);
  try {
    helper ??= makeHelper();
    // `process.env` is no plain object, which is all a thread can be handed.
    helper.worker.postMessage({ id, cmd, args, options: { ...options, ...(options.env && { env: { ...options.env } }) }, input });
  } catch (err) {
    closeAll(fds);
    throw err;
  }
  clearTimeout(helper.linger);
  helper.programs.set(id, { program, fds, name: path.basename(String(cmd)) });
  helper.worker.ref();
  return program;
}
