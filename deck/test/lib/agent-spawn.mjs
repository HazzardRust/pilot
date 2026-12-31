/** Stub agents that answer a start as `startProgram` does: no pid and no stdin, the brief as the 4th argument, the pid with `spawn`, later. */

import { EventEmitter } from 'node:events';

/** The starts asked for and not answered yet. */
const asked = new Set();

/** Answers every start asked for so far, for a test that reads what it left before its next turn; passes `result` through. */
export function begun(result) {
  for (const call of asked) call.begin();
  return result;
}

/**
 * A `spawn` that records each call and starts nothing. An agent begins by itself on the next microtask, or sooner with
 * `begin()`, or never with `fail(err)`; with `late` only when told. `exit()` ends it, and answers a start that led to.
 */
export function agentSpawn({ late = false } = {}) {
  const calls = [];
  const killed = [];
  const live = new Set();
  const spawn = (command, args, options, brief) => {
    const child = new EventEmitter();
    const pid = 40_000 + calls.length;
    let answered = false;
    const answer = () => !answered && (asked.delete(call), (answered = true));
    const call = {
      command, args, options, brief, child,
      begin() {
        if (!answer()) return;
        child.pid ??= pid;
        live.add(child.pid);
        child.emit('spawn');
      },
      fail(err) {
        if (answer()) child.emit('error', err);
      },
      exit(code = 0) {
        call.begin();
        live.delete(child.pid);
        child.emit('exit', code, null);
        begun();
      },
    };
    child.kill = () => killed.push(child.pid);
    calls.push(call);
    if (!late) {
      asked.add(call);
      queueMicrotask(call.begin);
    }
    return child;
  };
  return { calls, killed, spawn, alive: (pid) => live.has(pid) };
}
