/**
 * `pilot update` (handoff-cache S10, spec 11 and 12, L6): the version read around the two
 * `claude plugin` calls, through an injected runner, never the user's install.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { headOf, main, update } from '../update.mjs';

/** The commit the install record holds, and a later one the marketplace can offer. */
const INSTALLED = 'cfb2f3cd609a8d33df128e7aaee85758f6946195';
const NEWER = '1234abcd609a8d33df128e7aaee85758f6946195';

/** A scratch home holding an install record of pilot@pilot at `version`, in the shape Claude Code 2.1.328 writes it. */
function homeAt(t, version) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-update-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  writeInstalled(home, version);
  return home;
}

const installedAt = (home, version) => path.join(home, '.claude', 'plugins', 'cache', 'pilot', 'pilot', version);

function writeInstalled(home, version, commit = INSTALLED) {
  const dir = path.join(home, '.claude', 'plugins');
  fs.mkdirSync(dir, { recursive: true });
  const entry = {
    scope: 'user',
    installPath: installedAt(home, version),
    version,
    installedAt: '2026-09-15T07:21:31.144Z',
    lastUpdated: '2026-11-18T23:53:17.887Z',
    gitCommitSha: commit,
  };
  fs.writeFileSync(path.join(dir, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'pilot@pilot': [entry] } }));
}

/**
 * The pilot marketplace's clone offering `version`, recorded where Claude Code 2.1.328 records it: the
 * `known_marketplaces.json` entry is copied from a real one, its `installLocation` moved to the scratch home.
 */
function writeMarketplace(home, version) {
  const plugins = path.join(home, '.claude', 'plugins');
  const clone = path.join(plugins, 'marketplaces', 'pilot');
  fs.mkdirSync(path.join(clone, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(clone, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'pilot', version }));
  const known = { pilot: { source: { source: 'github', repo: 'HazzardRust/pilot' }, installLocation: clone, lastUpdated: '2026-11-18T23:53:11.147Z' } };
  fs.writeFileSync(path.join(plugins, 'known_marketplaces.json'), JSON.stringify(known));
}

/**
 * A runner that records each argv; on `marketplace update` the clone offers `offer`, and on
 * `plugin update` it installs `next`, the way the real CLI does.
 */
function runner(home, { next, offer = next, failOn } = {}) {
  const calls = [];
  const run = async (argv) => {
    calls.push(argv);
    if (failOn && argv.join(' ') === failOn) return { exitCode: 1, stdout: '', stderr: 'Failed to update plugin "pilot@pilot": network unreachable\n' };
    if (offer && argv.join(' ') === 'plugin marketplace update pilot') writeMarketplace(home, offer);
    if (next && argv.join(' ') === 'plugin update pilot@pilot') writeInstalled(home, next);
    return { exitCode: 0, stdout: '', stderr: '' };
  };
  return { run, calls };
}

/** `main`'s exit code and what it printed on each stream. */
async function cli(args, deps) {
  const out = [];
  const err = [];
  // An empty env: a CLAUDE_CONFIG_DIR in the caller's would point main at another install record.
  // Rune is in place unless a test says otherwise: the real one would download.
  const code = await main(args, { env: {}, rune: async () => ({ source: 'fetched' }), ...deps, stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
  return { code, out: out.join(''), err: err.join('') };
}

test('an update prints both versions', async (t) => {
  const home = homeAt(t, '0.9.9');
  const { run, calls } = runner(home, { next: '0.9.10' });
  assert.deepEqual(await update({ run, home, sessions: [] }), { before: '0.9.9', after: '0.9.10', changed: true, installPath: installedAt(home, '0.9.10') });
  assert.deepEqual(calls, [['plugin', 'marketplace', 'update', 'pilot'], ['plugin', 'update', 'pilot@pilot']], 'the marketplace first, then the plugin');

  const again = homeAt(t, '0.9.9');
  const printed = await cli([], { ...runner(again, { next: '0.9.10' }), home: again, sessions: [] });
  assert.deepEqual(printed, { code: 0, out: 'pilot 0.9.9 -> 0.9.10\nRune for pilot 0.9.10 is in place\n', err: '' });
});

test('a commit that cannot be compared is said', async (t) => {
  const said = { code: 0, out: 'pilot 0.9.9 is up to date by version; its commit could not be compared\nRune for pilot 0.9.9 is in place\n', err: '' };
  const home = homeAt(t, '0.9.9');
  const { run } = runner(home, { offer: '0.9.9' });
  assert.deepEqual(await cli([], { run, home, sessions: [], headOf: () => null }), said, 'no offered commit');
  assert.deepEqual(await cli([], { run, home, sessions: [], headOf: () => 'HEAD' }), said, 'an offered commit that is not one');
  writeInstalled(home, '0.9.9', null);
  assert.deepEqual(await cli([], { run, home, sessions: [], headOf: () => NEWER }), said, 'no installed commit');

  const bare = homeAt(t, '0.9.9');
  assert.deepEqual(await cli([], { ...runner(bare), home: bare, sessions: [], headOf: () => NEWER }), said, 'no marketplace record');

  const stuck = homeAt(t, '0.9.9');
  const other = runner(stuck, { offer: '0.9.10' });
  assert.deepEqual(await cli([], { ...other, home: stuck, sessions: [], headOf: () => NEWER }), said, 'the clone offers another version, which the update did not install');
});

test('the same commit is up to date', async (t) => {
  const home = homeAt(t, '0.9.9');
  const { run, calls } = runner(home, { offer: '0.9.9' });
  assert.deepEqual(await cli([], { run, home, sessions: [], headOf: () => INSTALLED }), { code: 0, out: 'pilot 0.9.9 is up to date\nRune for pilot 0.9.9 is in place\n', err: '' });
  assert.deepEqual(calls, [['plugin', 'marketplace', 'update', 'pilot']], 'the marketplace only: its version is the installed one');
});

test('newer code at the same version is not up to date', async (t) => {
  const home = homeAt(t, '0.9.9');
  const { run, calls } = runner(home, { offer: '0.9.9' });
  const printed = await cli([], { run, home, sessions: [], headOf: () => NEWER });
  assert.equal(printed.code, 0);
  assert.equal(printed.err, '');
  assert.match(printed.out, /^pilot 0\.9\.9 cfb2f3cd is installed; the marketplace offers 0\.9\.9 1234abcd,/);
  const lines = printed.out.split('\n').map((line) => line.trim());
  assert.ok(lines.includes('claude plugin uninstall pilot@pilot --keep-data'));
  assert.ok(lines.includes('claude plugin install pilot@pilot'));
  assert.doesNotMatch(printed.out, /is up to date/);
  assert.deepEqual(calls, [['plugin', 'marketplace', 'update', 'pilot']], 'it reinstalls nothing itself');
});

test('a directory with no .git has no commit', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-update-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-C', repo, ...args], { encoding: 'utf8', windowsHide: true }).trim();
  git('init', '-q');
  assert.equal(headOf(repo), null, 'git fails: no commit yet');
  git('commit', '-q', '--allow-empty', '--no-gpg-sign', '-m', 'one');
  assert.equal(headOf(repo), git('rev-parse', 'HEAD'));

  const plain = path.join(repo, 'plain');
  fs.mkdirSync(plain);
  assert.equal(headOf(plain), null, "not the parent repository's commit");
  fs.mkdirSync(path.join(plain, '.git'));
  assert.equal(headOf(plain), null, 'nor when its own .git is broken');
});

test('the refusal says what to do', async (t) => {
  const home = homeAt(t, '0.9.9');
  const { run, calls } = runner(home, { next: '0.9.10' });
  const sessions = ['harbour (Boats)', 'harbour'];
  assert.equal((await update({ run, home, sessions })).refused, 'open session');
  const rune = () => assert.fail('no Rune for an update that did not run');
  const printed = await cli([], { run, home, sessions, rune });
  assert.equal(printed.code, 1);
  assert.equal(printed.out, '');
  assert.deepEqual(printed.err.split('\n').slice(1, 3), ['  harbour (Boats)', '  harbour'], 'each session on a line of its own');
  assert.match(printed.err, /Run pilot stop/);
  assert.equal(calls.length, 0, 'no claude call is made while a session is open');
});

test('an update brings Rune', async (t) => {
  const asked = async (offer, state) => {
    const home = homeAt(t, '0.9.9');
    const calls = [];
    const rune = async (...given) => {
      calls.push(given);
      if (state instanceof Error) throw state;
      return state;
    };
    const { run } = runner(home, offer === '0.9.9' ? { offer } : { next: offer });
    return { home, calls, printed: await cli([], { run, home, sessions: [], rune, headOf: () => INSTALLED }) };
  };

  const newer = await asked('0.9.10', { source: 'fetched' });
  assert.deepEqual(newer.calls, [[installedAt(newer.home, '0.9.10'), '0.9.10']], 'the new folder and the new version');
  const same = await asked('0.9.9', { source: 'fetched' });
  assert.deepEqual(same.calls, [[installedAt(same.home, '0.9.9'), '0.9.9']], 'the installed one when nothing is newer');

  for (const state of [{ source: null, reason: 'x.exe does not match its pin; nothing stored, opening the page', fetchable: true }, new Error('EPERM')]) {
    const { printed } = await asked('0.9.10', state);
    assert.equal(printed.code, 0, 'the update still counts');
    assert.match(printed.out, /^pilot 0\.9\.9 -> 0\.9\.10\nRune was not fetched: .*run pilot deck\n$/);
    assert.doesNotMatch(printed.out, /opening the page/);
  }
  const blocked = await asked('0.9.10', { source: null, reason: 'no prebuilt Rune deck for linux-ia32', fetchable: false });
  assert.equal(blocked.printed.out, 'pilot 0.9.9 -> 0.9.10\nRune: no prebuilt Rune deck for linux-ia32\n');
});

test('a failed call is said', async (t) => {
  const home = homeAt(t, '0.9.9');
  const { run } = runner(home, { failOn: 'plugin update pilot@pilot' });
  const printed = await cli([], { run, home, sessions: [] });
  assert.equal(printed.code, 1);
  assert.equal(printed.out, '');
  assert.match(printed.err, /Failed to update plugin "pilot@pilot": network unreachable/);
});

test('a missing install record is said, and no claude call is made', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-update-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { run, calls } = runner(home);
  const printed = await cli([], { run, home, sessions: [] });
  assert.equal(printed.code, 1);
  assert.match(printed.err, /pilot@pilot/);
  assert.equal(calls.length, 0);
});

test('pilot update takes no arguments', async (t) => {
  const home = homeAt(t, '0.9.9');
  const { run, calls } = runner(home);
  const printed = await cli(['--force'], { run, home, sessions: [] });
  assert.equal(printed.code, 2);
  assert.match(printed.err, /usage: pilot update/);
  assert.equal(calls.length, 0);
});
