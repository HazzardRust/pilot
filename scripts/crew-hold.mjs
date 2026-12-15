/**
 * The gate hold's client (idle-nag-wait L1, L2, L5): while a test gate or `pilot checks --wait` runs, a holder child
 * keeps one `POST /api/crew-hold` open on the deck, so the deck counts the crew as seen in that repository. The holder
 * is a process of its own because `runTests` blocks its event loop in `spawnSync`, where no in-process request ever
 * connects; `spawn` starts the child before it returns, so the hold opens while the parent blocks.
 *
 * The parent keeps no referenced handle on it, so the hold never keeps a command alive, and the holder exits when
 * its stdin ends, which is the release or the parent's death, or when its request closes. Fail-open throughout: no
 * deck, a refusal or a restart ends the holder silently, and the command's output and exit are unchanged.
 *
 * `node scripts/crew-hold.mjs --hold <cwd>` is the holder.
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { deckUrl } from '../deck/tools.mjs';

const SELF = fileURLToPath(import.meta.url);
const NO_HOLD = () => {};

/**
 * Opens a gate hold for `cwd` and answers its release, which is good once. Never throws. Inside the suite's own gate
 * (`PILOT_GATE_HOME_STORE` set) it holds nothing, as the ledger writes nothing there: a test's gate is not the crew's.
 */
export function holdCrew(cwd) {
  if (process.env.PILOT_GATE_HOME_STORE) return NO_HOLD;
  let child;
  try {
    child = spawn(process.execPath, [SELF, '--hold', String(cwd)], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    child.on('error', NO_HOLD);
    child.stdin.on('error', NO_HOLD);
    child.unref();
    child.stdin.unref();
  } catch {
    child?.kill();
    return NO_HOLD;
  }
  let spent = false;
  return () => {
    if (spent) return;
    spent = true;
    child.stdin.destroy();
    child.kill();
  };
}

/** The holder: one open request to the deck, ended by stdin's end or the request's close, whichever is first. */
function hold(cwd) {
  const quit = () => process.exit(0);
  process.stdin.on('end', quit).on('close', quit).on('error', quit).resume();
  try {
    const { bearer } = createRequire(import.meta.url)('../hooks/lib/deck-secret.js');
    const body = JSON.stringify({ cwd });
    const headers = { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...bearer() };
    const request = http.request(new URL('/api/crew-hold', deckUrl()), { method: 'POST', headers });
    request.on('error', quit);
    request.on('response', (response) => {
      if (response.statusCode !== 200) return quit();
      response.on('end', quit).on('close', quit).on('error', quit).resume();
    });
    request.end(body);
  } catch {
    quit();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === '--hold') hold(process.argv[3]);
