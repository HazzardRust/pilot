/**
 * prebuilt-rune S4: `pinRelease` pins the three Rune binaries a release run built, in the
 * `release.json` shape S1's `readPin` reads, and refuses a file that is not its target's executable.
 *
 * Each test builds a directory of its own. The headers are the smallest each OS's loader format
 * allows; one test also pins this host's own node binary, a header no test wrote.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { pinCheck, pinRelease, releasePlan } from '../rune-pin.mjs';
import { readPin } from '../../deck/rune-bin.mjs';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'rune-pin.mjs');
const ASSETS = {
  'win32-x64': 'pilot-deck-win32-x64.exe',
  'darwin-arm64': 'pilot-deck-darwin-arm64',
  'linux-x64': 'pilot-deck-linux-x64',
};
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** A PE image for x64: `MZ`, the PE offset at 0x3C, `PE\0\0`, machine 0x8664. */
function pe() {
  const b = Buffer.alloc(0x80);
  b.write('MZ', 0, 'latin1');
  b.writeUInt32LE(0x40, 0x3c);
  b.write('PE\0\0', 0x40, 'latin1');
  b.writeUInt16LE(0x8664, 0x44);
  return b;
}

/** A 64-bit little-endian ELF for x86-64. */
function elf() {
  const b = Buffer.alloc(64);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]).copy(b, 0);
  b.writeUInt16LE(0x3e, 18);
  return b;
}

/** A 64-bit Mach-O for arm64 carrying one load command, LC_CODE_SIGNATURE unless `signed` is false. */
function macho({ signed = true } = {}) {
  const b = Buffer.alloc(32 + 16);
  b.writeUInt32LE(0xfeedfacf, 0);
  b.writeUInt32LE(0x0100000c, 4);
  b.writeUInt32LE(1, 16);
  b.writeUInt32LE(16, 20);
  b.writeUInt32LE(signed ? 0x1d : 0x19, 32);
  b.writeUInt32LE(16, 36);
  return b;
}

/** `b` with the 32-bit little-endian `value` written at `at`. */
function withU32(b, at, value) {
  b.writeUInt32LE(value, at);
  return b;
}

/** A directory holding `files` (asset name to bytes), removed after the test. */
function distDir(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-rune-pin-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), bytes);
  return dir;
}

const goodFiles = () => ({
  [ASSETS['win32-x64']]: Buffer.concat([pe(), Buffer.from('windows')]),
  [ASSETS['darwin-arm64']]: Buffer.concat([macho(), Buffer.from('macos')]),
  [ASSETS['linux-x64']]: Buffer.concat([elf(), Buffer.from('linux')]),
});

/** A package root holding `json` as its pin, as the plugin ships it. */
function rootWithPin(t, json) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-rune-pin-root-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'deck', 'rune'), { recursive: true });
  fs.writeFileSync(path.join(root, 'deck', 'rune', 'release.json'), json);
  return root;
}

test('a pin round-trips through the reader', (t) => {
  const files = goodFiles();
  for (const tag of ['v1.2.3', 'rune-scratch-0a1b2c3']) {
    const { json, problems } = pinRelease({ version: '1.2.3', tag, dir: distDir(t, files) });
    assert.deepEqual(problems, []);
    const root = rootWithPin(t, json);
    for (const [target, file] of Object.entries(ASSETS)) {
      const pin = readPin(root, '1.2.3', target);
      assert.equal(pin.sha256, sha256(files[file]), `${tag} ${target}`);
      assert.equal(pin.url, `https://github.com/HazzardRust/pilot/releases/download/${tag}/${file}`);
    }
  }
});

test("this host's own node binary passes its target's header check", { skip: !ASSETS[`${process.platform}-${process.arch}`] && 'no target for this host' }, (t) => {
  const files = goodFiles();
  const dir = distDir(t, files);
  fs.copyFileSync(process.execPath, path.join(dir, ASSETS[`${process.platform}-${process.arch}`]));
  assert.deepEqual(pinRelease({ version: '1.2.3', tag: 'v1.2.3', dir }).problems, []);
});

test('a wrong header is a problem', (t) => {
  const cases = [
    ['a Linux ELF under the Windows name', { [ASSETS['win32-x64']]: elf() }, ASSETS['win32-x64']],
    ['a Windows PE under the Linux name', { [ASSETS['linux-x64']]: pe() }, ASSETS['linux-x64']],
    ['an unsigned Mach-O', { [ASSETS['darwin-arm64']]: macho({ signed: false }) }, ASSETS['darwin-arm64']],
    ['an empty file', { [ASSETS['darwin-arm64']]: Buffer.alloc(0) }, ASSETS['darwin-arm64']],
    ['a Mach-O claiming 2^32-1 load commands', { [ASSETS['darwin-arm64']]: withU32(macho({ signed: false }), 16, 0xffffffff) }, ASSETS['darwin-arm64']],
    ['a PE offset past the end', { [ASSETS['win32-x64']]: withU32(pe(), 0x3c, 0xffffffff) }, ASSETS['win32-x64']],
  ];
  for (const [what, swap, file] of cases) {
    const { problems } = pinRelease({ version: '1.2.3', tag: 'v1.2.3', dir: distDir(t, { ...goodFiles(), ...swap }) });
    assert.equal(problems.length, 1, what);
    assert.match(problems[0], new RegExp(file.replace(/\./g, '\\.')), what);
  }
});

test('a missing target is a problem', (t) => {
  const files = goodFiles();
  delete files[ASSETS['linux-x64']];
  const { problems } = pinRelease({ version: '1.2.3', tag: 'v1.2.3', dir: distDir(t, files) });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /pilot-deck-linux-x64/);
});

test('a tag that does not match the version is a problem', (t) => {
  const dir = distDir(t, goodFiles());
  for (const tag of ['v1.2.4', 'v1.2', 'rune-scratch-XYZ', '1.2.3', 'rune-scratch-0a1b2c3/../x']) {
    const { problems } = pinRelease({ version: '1.2.3', tag, dir });
    assert.equal(problems.length, 1, tag);
    assert.match(problems[0], /tag/, tag);
  }
  assert.equal(pinRelease({ version: '1.2', tag: 'v1.2', dir }).problems.length, 1);
});

test('the job fails on a problem and prints no pin', (t) => {
  const files = goodFiles();
  files[ASSETS['win32-x64']] = elf();
  const dir = distDir(t, files);
  const bad = spawnSync(process.execPath, [SCRIPT, '1.2.3', 'v1.2.3', dir], { encoding: 'utf8', windowsHide: true });
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /pilot-deck-win32-x64\.exe/);

  fs.writeFileSync(path.join(dir, ASSETS['win32-x64']), pe());
  const good = spawnSync(process.execPath, [SCRIPT, '1.2.3', 'v1.2.3', dir], { encoding: 'utf8', windowsHide: true });
  assert.equal(good.status, 0, good.stderr);
  assert.equal(JSON.parse(good.stdout).tag, 'v1.2.3');
});

// release-on-version-bump S1: every trigger decision is releasePlan's (L1); one test per event row of today's workflow.
const SHA = '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567';
const plan = (input) =>
  releasePlan({ owner: 'HazzardRust', sha: SHA, version: '0.9.12', packageVersion: '0.9.12', released: false, ...input });

test('a pull request builds and never writes', () => {
  const got = plan({ event: 'pull_request', refType: 'branch', ref: '175/merge' });
  assert.deepEqual(got, { build: true, publish: false, prerelease: false, commitPin: false, tag: 'v0.9.12', problems: [] });
});

test('a scratch tag publishes a prerelease and commits nothing', () => {
  const got = plan({ event: 'push', refType: 'tag', ref: 'rune-scratch-0a1b2c3' });
  assert.deepEqual(got, { build: true, publish: true, prerelease: true, commitPin: false, tag: 'rune-scratch-0a1b2c3', problems: [] });

  for (const ref of ['rune-scratch-fffffff', 'rune-scratch-0a1b2c3/../x', 'v0.9.12']) {
    const bad = plan({ event: 'push', refType: 'tag', ref });
    assert.equal(bad.problems.length, 1, ref);
    assert.match(bad.problems[0], new RegExp(ref.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')), ref);
    assert.equal(bad.publish, false, ref);
  }
});

test('a dispatch on a branch releases v<version> with its pin', () => {
  const got = plan({ event: 'workflow_dispatch', refType: 'branch', ref: 'hazzardrust-pilot' });
  assert.deepEqual(got, { build: true, publish: true, prerelease: false, commitPin: true, tag: 'v0.9.12', problems: [] });

  const onTag = plan({ event: 'workflow_dispatch', refType: 'tag', ref: 'v0.9.11' });
  assert.deepEqual(onTag, { build: true, publish: false, prerelease: false, commitPin: false, tag: 'v0.9.12', problems: [] });
});

// release-on-version-bump S2: a push to the owner's pilot branch releases an unreleased version (L2, L3).
test('an unreleased version on the pilot branch is released', () => {
  const got = plan({ event: 'push', refType: 'branch', ref: 'hazzardrust-pilot' });
  assert.deepEqual(got, { build: true, publish: true, prerelease: false, commitPin: true, tag: 'v0.9.12', problems: [] });
});

test('a released version builds nothing', () => {
  for (const event of ['push', 'workflow_dispatch']) {
    const got = plan({ event, refType: 'branch', ref: 'hazzardrust-pilot', released: true });
    assert.equal(got.build, false, event);
    assert.equal(got.publish, false, event);
    assert.equal(got.commitPin, false, event);
  }
  assert.equal(plan({ event: 'pull_request', refType: 'branch', ref: '175/merge', released: true }).build, true);
  const scratch = plan({ event: 'push', refType: 'tag', ref: 'rune-scratch-0a1b2c3', released: true });
  assert.equal(scratch.publish && scratch.prerelease, true);
});

test('another branch never publishes', () => {
  for (const ref of ['feat-pilot', 'main', 'hazzardrust-pilot-x']) {
    const got = plan({ event: 'push', refType: 'branch', ref });
    assert.equal(got.build, false, ref);
    assert.equal(got.publish, false, ref);
    assert.equal(got.commitPin, false, ref);
  }
});

test('a version mismatch stops the run', () => {
  const got = plan({ event: 'push', refType: 'branch', ref: 'hazzardrust-pilot', packageVersion: '0.9.13' });
  assert.deepEqual(got.problems, ['plugin.json says 0.9.12, package.json says 0.9.13']);
  assert.equal(got.publish, false);
});

test('a version carrying a newline is a problem and publishes nothing', () => {
  const version = '0.9.12\npublish=true';
  const got = plan({ event: 'push', refType: 'branch', ref: 'hazzardrust-pilot', version, packageVersion: version });
  assert.equal(got.problems.length, 1);
  assert.equal(got.publish, false);
});

test('the plan job prints its outputs and fails on a problem', () => {
  const version = JSON.parse(fs.readFileSync(path.join(path.dirname(SCRIPT), '..', '.claude-plugin', 'plugin.json'), 'utf8')).version;
  const run = (env) =>
    spawnSync(process.execPath, [SCRIPT, 'plan'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, SHA, OWNER: 'HazzardRust', ...env } });

  const pr = run({ EVENT: 'pull_request', REF_TYPE: 'branch', REF: '175/merge' });
  assert.equal(pr.status, 0, pr.stderr);
  assert.equal(pr.stdout, `build=true\npublish=false\nprerelease=false\ncommitPin=false\ntag=v${version}\nversion=${version}\n`);

  const bad = run({ EVENT: 'push', REF_TYPE: 'tag', REF: 'rune-scratch-fffffff' });
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /rune-scratch-fffffff/);
});

// rune-polish S1: a PR into main carries the pin of the version it ships (L7).

test('a version with an older pin is refused', () => {
  const problems = pinCheck({ version: '0.9.13', pin: { version: '0.9.12', tag: 'v0.9.12' } });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /0\.9\.13/);
  assert.match(problems[0], /0\.9\.12/);
});

test('a version with its own pin passes', () => {
  assert.deepEqual(pinCheck({ version: '0.9.13', pin: { version: '0.9.13', tag: 'v0.9.13' } }), []);
  assert.equal(pinCheck({ version: '0.9.13', pin: null }).length, 1);
  assert.match(pinCheck({ version: '0.9.13', pin: '0.9.13' })[0], /no Rune pin/);
  assert.equal(pinCheck({ version: '0.9.13', pin: { version: '0.9.13', tag: 'rune-scratch-abcdef1' } }).length, 1);
});

test('the check verb reads the tree it is given and exits 1 on a problem', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rune-pin-check-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.claude-plugin'));
  fs.mkdirSync(path.join(root, 'deck', 'rune'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '0.9.13' }));
  const check = () => spawnSync(process.execPath, [SCRIPT, 'check', root], { encoding: 'utf8', windowsHide: true });

  const missing = check();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /0\.9\.13/);

  fs.writeFileSync(path.join(root, 'deck', 'rune', 'release.json'), JSON.stringify({ version: '0.9.12', tag: 'v0.9.12' }));
  const older = check();
  assert.equal(older.status, 1);
  assert.match(older.stderr, /0\.9\.12/);

  fs.writeFileSync(path.join(root, 'deck', 'rune', 'release.json'), JSON.stringify({ version: '0.9.13', tag: 'v0.9.13' }));
  const own = check();
  assert.equal(own.status, 0, own.stderr);
  assert.equal(own.stderr, '');

  fs.writeFileSync(path.join(root, 'deck', 'rune', 'release.json'), '{ "version": ');
  const torn = check();
  assert.equal(torn.status, 1);
  assert.match(torn.stderr, /^rune-pin check: .*release\.json/);
});
