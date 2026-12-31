/**
 * A short program run to its end off the deck's main thread, its output gathered: `execFile`'s shape over `startProgram`
 * (usage-limit-wait spec 10), for the git calls and the backup, which ask for an answer and stream nothing.
 */
import { startProgram } from './starter.mjs';

/**
 * Runs `cmd` and calls `done(error, stdout, stderr)` once. `error` is null on exit 0; else it carries `code`, and `killed`
 * when a signal ended it, `options.timeout`'s own too, or it printed over `maxBuffer` characters. Answers the program.
 */
export function runProgram(cmd, args, { maxBuffer = 1024 * 1024, ...options }, done) {
  const program = startProgram(cmd, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  const said = { stdout: '', stderr: '' };
  let finished = false;
  const finish = (error) => {
    if (finished) return;
    finished = true;
    done(error, said.stdout, said.stderr);
  };
  for (const name of ['stdout', 'stderr']) {
    program[name].setEncoding('utf8');
    program[name].on('data', (chunk) => {
      if (finished) return;
      said[name] += chunk;
      if (said[name].length <= maxBuffer) return;
      program.kill();
      finish(new Error(`${name} maxBuffer length exceeded`));
    });
  }
  program.on('error', finish);
  program.on('close', (code, signal) => finish(code === 0 ? null : Object.assign(new Error(`Command failed: ${[cmd, ...args].join(' ')}`), { code, killed: signal !== null })));
  return program;
}
