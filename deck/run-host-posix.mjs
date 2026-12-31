/**
 * The macOS and Linux host of a command run from the deck (run-from-deck A6, A8). `deck/run-host.mjs` passes this text in
 * its start arguments, so no file is read at a press. It leads a process group of its own, starts the program in it with
 * the deck's end of its output, and reports over the socket. The socket closing, or the command ending, ends the group.
 */
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';

const { name, word, program, args, dir } = JSON.parse(process.argv[1]);

const endGroup = () => {
  try {
    process.kill(-process.pid, 'SIGKILL');
  } catch {
    process.exit(1); // it leads no group, so it started nothing
  }
};

// A command that signals its own group, as `kill 0` does, must not take the one that reports it.
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => {});

const deck = net.connect(name);
const refuse = (why) => deck.end(`no ${Buffer.from(why).toString('base64')}\n`);
deck.on('error', () => {}); // 'close' follows, and ends the group
deck.on('close', endGroup);
deck.resume();
deck.on('connect', () => {
  deck.write(`${word}\n`);
  try {
    process.kill(-process.pid, 0);
  } catch {
    return void refuse('the command could not be given a process group of its own');
  }
  const command = spawn(program, args, { cwd: dir, stdio: ['ignore', 1, 1], windowsHide: true });
  command.on('error', (err) => refuse(err.message));
  command.on('spawn', () => deck.write('ready\n'));
  command.on('exit', (code, signal) => deck.write(`end ${code ?? 128 + os.constants.signals[signal]}\n`, endGroup));
});
