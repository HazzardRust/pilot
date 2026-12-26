/**
 * Loaded with `--import` into the deck `bench-deck.mjs --replay` measures, its workers included: no child ever starts
 * (no git, no lander, no session, no process list) and no process is signalled, only asked after. Each start fails as a
 * missing program does.
 */

import cp from 'node:child_process';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import { PassThrough } from 'node:stream';

const refused = () => Object.assign(new Error('bench: no children'), { code: 'ENOENT' });
cp.spawnSync = () => ({ status: 1, error: refused(), stdout: '', stderr: '', signal: null, pid: 0, output: [null, '', ''] });
cp.execSync = cp.execFileSync = () => { throw refused(); };
cp.spawn = cp.execFile = cp.exec = cp.fork = (...args) => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), ref() {}, unref() {}, kill() {} });
  const done = args.at(-1);
  setImmediate(() => {
    if (typeof done === 'function') return done(refused(), '', '');
    child.emit('error', refused());
    child.emit('close', 1);
  });
  return child;
};
const kill = process.kill.bind(process);
process.kill = (pid, signal) => { if (signal !== 0) throw refused(); return kill(pid, 0); };
syncBuiltinESMExports();
