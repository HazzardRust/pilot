/**
 * The helper thread (usage-limit-wait L5): starts each program `deck/starter.mjs` asks for and tells what becomes of it.
 * On Windows a program's first start holds its thread for seconds while the system scans it, so it is never main's.
 */
import { spawn } from 'node:child_process';
import { parentPort } from 'node:worker_threads';

/** An error in the fields a structured clone keeps of one. */
const plain = ({ message, code, errno, syscall, path }) => ({ message, code, errno, syscall, path });

parentPort.on('message', ({ id, cmd, args, options, input }) => {
  const tell = (event, more) => parentPort.postMessage({ id, event, ...more });
  // Said here, since Node says no 'close' for some failed starts; main hears the first one alone.
  const failed = (err) => {
    tell('error', { error: plain(err) });
    if (child?.pid === undefined) tell('close', { code: null, signal: null });
  };
  let child;
  try {
    child = spawn(cmd, args, { ...options, windowsHide: true });
  } catch (err) {
    failed(err);
    return;
  }
  child.on('error', failed);
  child.on('spawn', () => tell('spawn', { pid: child.pid }));
  child.on('exit', (code, signal) => tell('exit', { code, signal }));
  child.on('close', (code, signal) => tell('close', { code, signal }));
  for (const name of ['stdout', 'stderr']) child[name]?.on('data', (chunk) => tell('output', { name, chunk }));
  child.stdin?.on('error', (err) => tell('unread', { error: plain(err) }));
  child.stdin?.end(input);
});
