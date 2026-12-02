#!/usr/bin/env node
/**
 * The pin a Rune release ships (prebuilt-rune S4, ADR 0224): the publish run hands this the three
 * binaries its build jobs made, and it writes `deck/rune/release.json` in the shape `readPin`
 * (`deck/rune-bin.mjs`) reads.
 *
 *   node scripts/rune-pin.mjs <version> <tag> <dir>   # the pin on stdout; problems on stderr, exit 1
 *   node scripts/rune-pin.mjs plan                    # the release plan for EVENT, REF_TYPE, REF, SHA, OWNER,
 *                                                     # RELEASED as key=value lines; problems on stderr, exit 1
 *   node scripts/rune-pin.mjs check [root]            # plugin.json's version has its own pin under root
 *                                                     # (default cwd); problems on stderr, exit 1
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TAG } from '../deck/rune-bin.mjs';

/** Each target's asset name (A8). */
export const ASSETS = {
  'win32-x64': 'pilot-deck-win32-x64.exe',
  'darwin-arm64': 'pilot-deck-darwin-arm64',
  'linux-x64': 'pilot-deck-linux-x64',
};

const SEMVER = /^\d+\.\d+\.\d+$/;

const u16 = (b, at) => (b.length >= at + 2 ? b.readUInt16LE(at) : -1);
const u32 = (b, at) => (b.length >= at + 4 ? b.readUInt32LE(at) : -1);

/** A PE image for x64: `MZ`, then `PE\0\0` at the offset 0x3C holds, machine AMD64. */
function isWindowsX64(b) {
  const pe = u32(b, 0x3c);
  return b.subarray(0, 2).toString('latin1') === 'MZ' && pe > 0 && b.subarray(pe, pe + 4).toString('latin1') === 'PE\0\0' && u16(b, pe + 4) === 0x8664;
}

/** A 64-bit little-endian ELF for x86-64. */
function isLinuxX64(b) {
  return u32(b, 0) === 0x464c457f && b[4] === 2 && b[5] === 1 && u16(b, 18) === 0x3e;
}

/** A 64-bit Mach-O for arm64 that carries a code signature (the linker's ad-hoc one, spec 1). */
function isSignedDarwinArm64(b) {
  if (u32(b, 0) !== 0xfeedfacf || u32(b, 4) !== 0x0100000c) return false;
  let at = 32;
  for (let i = u32(b, 16); i > 0; i--) {
    const cmd = u32(b, at);
    const size = u32(b, at + 4);
    if (cmd === 0x1d) return true; // LC_CODE_SIGNATURE
    if (size < 8) return false;
    at += size;
  }
  return false;
}

const HEADERS = {
  'win32-x64': [isWindowsX64, 'a Windows x64 executable'],
  'darwin-arm64': [isSignedDarwinArm64, 'a signed macOS arm64 executable'],
  'linux-x64': [isLinuxX64, 'a Linux x64 executable'],
};

/** The pin for the binaries in `dir`, and every reason it must not ship; `json` is empty when there is one. */
export function pinRelease({ version, tag, dir }) {
  const problems = [];
  if (typeof version !== 'string' || !SEMVER.test(version)) problems.push(`version must be x.y.z, got ${JSON.stringify(version)}`);
  // A release tag must be this version's; any other tag `readPin` accepts is a scratch prerelease's (A9, L6).
  else if (tag?.startsWith('v') ? tag !== `v${version}` : !TAG.test(tag ?? '')) problems.push(`tag ${JSON.stringify(tag)} is neither v${version} nor a rune-scratch-<sha> tag`);
  const assets = {};
  for (const [target, file] of Object.entries(ASSETS)) {
    let bytes;
    try {
      bytes = fs.readFileSync(path.join(dir, file));
    } catch (err) {
      problems.push(`${file} is missing: ${err.code ?? err.message}`);
      continue;
    }
    const [isTarget, what] = HEADERS[target];
    if (!isTarget(bytes)) {
      problems.push(`${file} is not ${what}`);
      continue;
    }
    assets[target] = { file, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  if (problems.length) return { json: '', problems };
  return { json: `${JSON.stringify({ version, tag, assets }, null, 2)}\n`, problems };
}

/**
 * Why `pin` is not the pin a release of `version` ships, as one problem at most; `[]` when it is (rune-polish L7).
 * A PR into main runs this, so a version never reaches main without its own `v<version>` pin.
 */
export function pinCheck({ version, pin }) {
  if (!pin || typeof pin !== 'object' || Array.isArray(pin)) return [`plugin.json says ${version}, and no Rune pin is committed for it`];
  if (pin.version !== version) return [`plugin.json says ${version}, the Rune pin is for ${pin.version}`];
  if (pin.tag !== `v${version}`) return [`the Rune pin for ${version} names tag ${JSON.stringify(pin.tag)}, not v${version}`];
  return [];
}

/** `pinCheck` over the tree at `root`: the version in its plugin.json against its committed pin; an unreadable file is a problem. */
function checkTree(root) {
  const read = (file, missing) => {
    try {
      return { json: JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')) };
    } catch (err) {
      if (err.code === 'ENOENT' && missing !== undefined) return { json: missing };
      return { problem: `${file} is unreadable: ${err.code ?? err.message}` };
    }
  };
  const plugin = read('.claude-plugin/plugin.json');
  const pin = read('deck/rune/release.json', null);
  const problems = [plugin.problem, pin.problem].filter(Boolean);
  return problems.length ? problems : pinCheck({ version: plugin.json?.version, pin: pin.json });
}

const SCRATCH = 'rune-scratch-';
const NOTHING = { build: false, publish: false, prerelease: false, commitPin: false };

/**
 * What one run of the release workflow does (release-on-version-bump L1): the workflow only executes this.
 * A pull_request builds and pins and never writes (prebuilt-rune L7); a `rune-scratch-<sha>` tag push naming its
 * commit publishes a prerelease and commits nothing (A9); a dispatch on a branch publishes `v<version>` and commits
 * its pin there; a dispatch on a tag only builds. A push to the owner's pilot branch releases like a dispatch on it
 * (L3), any other branch push does nothing, and a version already `released` builds nothing on push or dispatch (L2).
 */
export function releasePlan({ event, refType, ref, sha, owner, version, packageVersion, released }) {
  const problems = [];
  if (typeof version !== 'string' || !SEMVER.test(version)) problems.push(`version must be x.y.z, got ${JSON.stringify(version)}`);
  if (version !== packageVersion) problems.push(`plugin.json says ${version}, package.json says ${packageVersion}`);
  const scratch = event === 'push' && refType === 'tag';
  const tag = scratch ? ref : `v${version}`;
  if (scratch && !(ref?.startsWith(SCRATCH) && TAG.test(ref) && sha?.startsWith(ref.slice(SCRATCH.length)))) {
    problems.push(`tag ${JSON.stringify(ref)} is not a rune-scratch-<sha> tag naming ${sha}`);
  }
  if (problems.length) return { ...NOTHING, tag, problems };
  if (released && event !== 'pull_request' && !scratch) return { ...NOTHING, tag, problems };
  const pilotBranch = event === 'push' && refType === 'branch' && ref === `${owner.toLowerCase()}-pilot`;
  if (event === 'push' && !scratch && !pilotBranch) return { ...NOTHING, tag, problems };
  const onBranch = pilotBranch || (event === 'workflow_dispatch' && refType === 'branch');
  return { build: true, publish: scratch || onBranch, prerelease: scratch, commitPin: onBranch, tag, problems };
}

/** The plan for the run the environment names, as `key=value` lines for `$GITHUB_OUTPUT`; a problem exits 1. */
function planFromEnv(env) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const versionOf = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')).version;
  const version = versionOf('.claude-plugin/plugin.json');
  const { problems, ...plan } = releasePlan({
    event: env.EVENT,
    refType: env.REF_TYPE,
    ref: env.REF,
    sha: env.SHA,
    owner: env.OWNER,
    version,
    packageVersion: versionOf('package.json'),
    released: env.RELEASED === 'true',
  });
  if (problems.length) {
    for (const problem of problems) process.stderr.write(`rune-pin plan: ${problem}\n`);
    process.exit(1);
  }
  for (const [key, value] of Object.entries({ ...plan, version })) process.stdout.write(`${key}=${value}\n`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain && process.argv[2] === 'plan') {
  planFromEnv(process.env);
} else if (isMain && process.argv[2] === 'check') {
  const problems = checkTree(path.resolve(process.argv[3] ?? '.'));
  for (const problem of problems) process.stderr.write(`rune-pin check: ${problem}\n`);
  if (problems.length) process.exit(1);
} else if (isMain) {
  const [version, tag, dir] = process.argv.slice(2);
  const { json, problems } = pinRelease({ version, tag, dir: dir ?? '' });
  if (problems.length) {
    for (const problem of problems) process.stderr.write(`rune-pin: ${problem}\n`);
    process.exit(1);
  }
  process.stdout.write(json);
}
