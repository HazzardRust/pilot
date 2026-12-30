/**
 * deck-never-blocks S6 (spec 2; L14): every child-process call the daemon's modules can reach is on one of the two lists, a
 * start nobody waits for too (usage-limit-wait spec 15). A new one goes off main, a start through `deck/starter.mjs` and
 * one waited for through `deck/off-main.mjs`, that one then on `IMPORTED_ONLY`; `sync-calls-driven.test.mjs`
 * proves that list. Adding to `ON_MAIN` needs its measured ms.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { IMPORTED_ONLY, ON_MAIN, isListed, syncCallsIn } from './lib/sync-calls.mjs';

const DAEMON = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'daemon.mjs');

/** A daemon's shape in a temp folder: an entry, a route it imports, and a CommonJS helper the route requires. `files` lays over it. */
function aTree(t, files = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-calls-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const tree = {
    'entry.mjs': "import { route } from './route.mjs';\nroute();\n",
    'route.mjs': "/**\n * Never execFileSync here: it holds main.\n */\nexport function route({ spawn = String } = {}) {\n  // not spawnSync either\n  return spawn(/a/.exec('a'));\n}\n",
    ...files,
  };
  for (const [name, text] of Object.entries(tree)) fs.writeFileSync(path.join(dir, name), text);
  return () => syncCallsIn(path.join(dir, 'entry.mjs')).map(({ file, fn, call }) => [path.basename(file), fn, call]);
}

test('a new call site fails', (t) => {
  assert.deepEqual(aTree(t)(), [], 'prose that names a call is no call, nor is a word of the same name');

  const called = "import { execFileSync } from 'node:child_process';\nconst LIMIT = 5;\nexport function route() {\n  const ask = () => execFileSync('git', []);\n  return ask();\n}\n";
  assert.deepEqual(aTree(t, { 'route.mjs': called })(), [['route.mjs', 'route', 'execFileSync']]);
});

test('a call is found however it is reached', (t) => {
  const cases = {
    'handed on as a value': ["import { spawnSync } from 'node:child_process';\nexport const route = (run = spawnSync) => run('git');\n", 'route', 'spawnSync'],
    'on the module object': ["import cp from 'node:child_process';\nexport function route() {\n  cp.execSync('git');\n}\n", 'route', 'execSync'],
    'renamed at its import': ["import { execFileSync as run } from 'node:child_process';\nexport const route = () => run('git');\n", '(module)', 'execFileSync'],
    'nobody waits for it': ["import { spawn } from 'node:child_process';\nexport function route() {\n  spawn('git').unref();\n}\n", 'route', 'spawn'],
    'nobody waits for it, on the module object': ["import * as cp from 'node:child_process';\nexport const route = () => cp.exec('git');\n", 'route', 'exec'],
    'nobody waits for it, from an import()': ["export async function route() {\n  (await import('node:child_process')).fork('a.mjs');\n}\n", 'route', 'fork'],
    'nobody waits for it, renamed': ["import { execFile as run } from 'node:child_process';\nexport const route = () => run('git');\n", '(module)', 'execFile'],
    'as the module loads': ["import { execSync } from 'node:child_process';\nexport function route() {}\nif (route) {\n  execSync('git');\n}\n", '(module)', 'execSync'],
  };
  for (const [how, [text, fn, call]] of Object.entries(cases)) assert.deepEqual(aTree(t, { 'route.mjs': text })(), [['route.mjs', fn, call]], how);

  const helper = "const { execFileSync } = require('child_process');\nfunction kill() {\n  execFileSync('taskkill');\n}\nmodule.exports = { kill };\n";
  const through = {
    'a require': "import { createRequire } from 'node:module';\nexport const route = () => createRequire(import.meta.url)('./helper.cjs').kill();\n",
    'an import()': "export const route = async () => (await import('./helper.cjs')).kill();\n",
    're-export': "export { kill as route } from './helper.cjs';\n",
  };
  for (const [how, text] of Object.entries(through)) assert.deepEqual(aTree(t, { 'route.mjs': text, 'helper.cjs': helper })(), [['helper.cjs', 'kill', 'execFileSync']], how);
});

test("the daemon's graph holds only listed calls", () => {
  const sites = syncCallsIn(DAEMON);
  const allowedAt = ON_MAIN.map(({ file, site }) => ({ file, fn: site }));
  const known = [...allowedAt, ...IMPORTED_ONLY];

  const unlisted = sites.filter((site) => !isListed(known, site));
  assert.deepEqual(unlisted, [], 'a child process holds every page while it starts: start it through startProgram, or run it through offMain when it is waited for, then list it in IMPORTED_ONLY');
  const gone = known.filter((entry) => !isListed(sites, entry));
  assert.deepEqual(gone, [], 'a listed call is gone: take it off its list');
  assert.deepEqual(ON_MAIN.map(({ fn }) => fn), ['isBypassed', 'smartAppControl'], 'main keeps two (L14)');
});
