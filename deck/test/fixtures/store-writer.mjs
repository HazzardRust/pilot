/**
 * The child of `store-safety.test.mjs`: replies to one thread of the store `PILOT_DECK_DIR` names, as fast as it can, and
 * writes one line a reply only once the store has answered it, `+ <text>` stored or `- <text>` refused. It says `ready`
 * and waits for a line, so two of them start together. Any other failure ends it with an exit code.
 *
 * `node store-writer.mjs <thread> <name> <count>`; with no arguments it does nothing, since the gate's glob runs it too.
 */
import fs from 'node:fs';

import { addReply } from '../../store.mjs';

const [thread, name, count] = process.argv.slice(2);
/** Straight to the pipe: a line this process still held when killed would be an acknowledgement nobody got. */
const say = (line) => fs.writeSync(1, `${line}\n`);

function write() {
  for (let n = 0; n < Number(count); n += 1) {
    const text = `${name}-${n}`;
    try {
      addReply(thread, text);
    } catch (err) {
      if (err.name !== 'StaleSave') throw err;
      say(`- ${text}`);
      continue;
    }
    say(`+ ${text}`);
  }
  process.stdin.destroy();
}

if (thread) {
  process.stdin.once('data', write);
  say('ready');
}
