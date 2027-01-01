/**
 * Asking a pilot command for help never runs it (help-never-runs S1). Every spawned command here
 * carries a tripwire: a process start, a signal, a connection, a listen or a file write is refused
 * and recorded, so a command that runs anyway does nothing and fails its test. `status --help`,
 * which without the check is only a usage error, goes first, and the walk stops there if it fails.
 */

import { REAL_HOME, FAKE_HOME } from './lib/fake-home.mjs';
import '../../deck/test/no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startScratch, stopScratch } from '../../deck/scratch.mjs';
import { helpSubcommands } from './lib/help-subcommands.mjs';

const PILOT = fileURLToPath(new URL('../../bin/pilot.mjs', import.meta.url));

/** Every command the dispatcher answers to, read from its source, and every one the usage lists. */
const COMMANDS = [...new Set([
  ...[...fs.readFileSync(PILOT, 'utf8').matchAll(/command === '([a-z][a-z-]*)'/g)].map((m) => m[1]),
  ...helpSubcommands(),
])].filter((name) => name !== 'help');

const TRIPWIRE = `
import cp from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { syncBuiltinESMExports } from 'node:module';
const record = fs.appendFileSync.bind(fs);
const trip = (what) => () => { record(process.env.TRIPPED, what + '\\n'); throw new Error('tripwire: ' + what); };
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) cp[name] = trip(name);
for (const name of ['writeFile', 'appendFile', 'mkdir', 'mkdtemp', 'rename', 'rm', 'rmdir', 'unlink', 'copyFile', 'cp', 'truncate', 'symlink', 'link']) {
  for (const [on, key] of [[fs, name], [fs, name + 'Sync'], [fs.promises, name]]) if (on[key]) on[key] = trip(key);
}
fs.createWriteStream = trip('createWriteStream');
const open = fs.openSync;
fs.openSync = (file, flags = 'r', ...rest) => (flags === 'r' || flags === 0 ? open(file, flags, ...rest) : trip('openSync')());
const kill = process.kill.bind(process);
process.kill = (pid, signal) => (signal === 0 ? kill(pid, 0) : trip('kill')());
net.Socket.prototype.connect = trip('connect');
net.Server.prototype.listen = trip('listen');
syncBuiltinESMExports();
`;

/** A scratch folder to run in, with the tripwire's log beside it. `ends` run, last first, before it is removed. */
function scratch(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-help-'));
  const ends = [];
  // One hook: a listener holds the folder as its cwd, so it is ended and gone before the removal.
  t.after(async () => {
    for (const end of ends.reverse()) await end();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });
  const cwd = path.join(root, 'cwd');
  fs.mkdirSync(cwd);
  return { ends, cwd, tripped: path.join(root, 'tripped'), env: { PILOT_DECK_DIR: path.join(root, 'store'), PILOT_DECK_PORT: '1' } };
}

/** `node bin/pilot.mjs <args>` under the tripwire. */
function pilot({ cwd, tripped, env }, ...args) {
  assert.notEqual(FAKE_HOME, REAL_HOME);
  const flags = ['--import', `data:text/javascript,${encodeURIComponent(TRIPWIRE)}`];
  const child = spawn(process.execPath, [...flags, PILOT, ...args], { cwd, env: { ...process.env, ...env, TRIPPED: tripped }, windowsHide: true, timeout: 30_000 });
  child.stdin.end();
  const said = { out: '', err: '' };
  child.stdout.on('data', (chunk) => (said.out += chunk));
  child.stderr.on('data', (chunk) => (said.err += chunk));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, ...said })));
}

const trips = ({ tripped }) => (fs.existsSync(tripped) ? fs.readFileSync(tripped, 'utf8') : '');

async function guarded(where) {
  const { code } = await pilot(where, 'status', '--help');
  assert.equal(code, 0, 'no help check: nothing else is run');
}

/** `ask` for each command, a few at a time. */
async function walk(ask) {
  for (let i = 0; i < COMMANDS.length; i += 6) await Promise.all(COMMANDS.slice(i, i + 6).map(ask));
}

/** Every file and folder under `dir`, with each file's size and time. */
const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((name) => {
  const stat = fs.statSync(path.join(dir, name));
  return `${name} ${stat.isFile() ? `${stat.size} ${stat.mtimeMs}` : ''}`;
});

test('the help word counts up to a bare --, for gh-stub only as its first argument', async (t) => {
  const where = scratch(t);
  await guarded(where);
  for (const args of [['gc', 'extra', '--help'], ['--dir', where.cwd, 'gc', '-h'], ['stop', '-h'], ['state', '-h'], ['usage', '-h'], ['verdicts', 'x.md', '--help'], ['gh-stub', '--help']]) {
    const { code, out } = await pilot(where, ...args);
    assert.equal(code, 0, args.join(' '));
    assert.match(out, /pilot (gc|verdicts|gh-stub|stop|state|logging)/, args.join(' '));
  }
  // Not asked for help: each is the command's own usage error, which runs nothing either.
  for (const args of [['status', '--', '--help'], ['gh-stub', '--bogus', '--help']]) {
    assert.notEqual((await pilot(where, ...args)).code, 0, args.join(' '));
  }
  const unknown = await pilot(where, 'nonsense', '--help');
  assert.equal(unknown.code, 1);
  assert.match(unknown.err, /there is no "nonsense" command/);
  assert.equal(trips(where), '');
});

// One walk for both: what each command prints, and that asking beside a live deck and listener touched nothing.
test('every command answers help, and help starts, stops and changes nothing', { timeout: 300_000 }, async (t) => {
  const where = scratch(t);
  await guarded(where);
  const deck = await startScratch();
  where.ends.push(() => stopScratch(deck.pid));
  where.env = { PILOT_DECK_DIR: deck.dir, PILOT_DECK_PORT: new URL(deck.url).port };
  const listener = spawn(process.execPath, [PILOT, 'wait', '--timeout', '5'], { cwd: where.cwd, env: { ...process.env, ...where.env }, stdio: 'ignore', windowsHide: true });
  const gone = new Promise((resolve) => listener.on('exit', resolve));
  where.ends.push(() => (listener.kill(), gone));
  const before = [snapshot(where.cwd), snapshot(FAKE_HOME)];

  await walk(async (command) => {
    const name = command === 'usage' ? 'logging' : command;
    const { code, out, err } = await pilot(where, command, '--help');
    assert.deepEqual({ code, err }, { code: 0, err: '' }, `pilot ${command} --help`);
    assert.ok(out.includes(`pilot ${name}`), `pilot ${command} --help prints its own help, not: ${out.slice(0, 200)}`);
    assert.ok(out.length < 4000, `pilot ${command} --help prints one command's help, not the whole usage`);
  });

  assert.equal(trips(where), '');
  assert.deepEqual([snapshot(where.cwd), snapshot(FAKE_HOME)], before);
  assert.equal(listener.exitCode, null, 'the listener still runs');
  assert.equal((await (await fetch(`${deck.url}/api/health`)).json()).pid, deck.pid);
});

test('deck help never reaches a deck', async (t) => {
  const where = scratch(t);
  await guarded(where);
  const deck = await startScratch();
  where.ends.push(() => stopScratch(deck.pid));
  where.env = { PILOT_DECK_DIR: deck.dir, PILOT_DECK_PORT: new URL(deck.url).port };
  for (const args of [['deck', '--help'], ['deck', '--rotate', '-h'], ['deck', '--stop', String(deck.pid), '--help']]) {
    const { code, out } = await pilot(where, ...args);
    assert.equal(code, 0, args.join(' '));
    assert.match(out, /pilot deck --scratch/);
  }
  // No connection to the deck and no window: either would trip.
  assert.equal(trips(where), '');
});
