#!/usr/bin/env node
/**
 * One command for a release: takes the pilot branch's tip as origin has it now, writes the next
 * version into the files that carry it (`bump`), commits that alone and pushes it there. That push
 * makes `Rune release` build and pin the Rune deck (ADR 0235), and the release PR carries both to main.
 * It works in a worktree of its own, so the checkout it is run from is never touched.
 *
 *   npm run release                          # the next patch
 *   npm run release -- minor|major|<x.y.z>
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bump } from './bump.mjs';
import { assertPushable, firstLine, git as gitAt, pilotBranch } from './pilot-branch.mjs';

const PARTS = ['major', 'minor', 'patch'];

/** The version `ask` names after `current`: the next of one part, or an `x.y.z` that is higher; throws otherwise. */
export function nextVersion(current, ask = 'patch') {
  const now = current.split('.').map(Number);
  const part = PARTS.indexOf(ask);
  if (part >= 0) return now.map((n, i) => (i < part ? n : i === part ? n + 1 : 0)).join('.');
  if (!/^\d+\.\d+\.\d+$/.test(ask)) throw new Error(`say patch, minor, major or x.y.z, not ${JSON.stringify(ask)}`);
  const then = ask.split('.').map(Number);
  const at = then.findIndex((n, i) => n !== now[i]);
  if (at < 0 || then[at] < now[at]) throw new Error(`${ask} is not higher than ${current}`);
  return ask;
}

/** Bumps, commits and pushes onto the pilot branch of `cwd`'s origin; `{ from, version, branch, sha }`. */
export function releaseVersion({ cwd, ask }) {
  const git = (...args) => gitAt(cwd, ...args);
  const branch = pilotBranch((args) => git(...args));
  assertPushable(branch, { git: (args) => git(...args) });
  git('fetch', '-q', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
  const tip = git('rev-parse', `refs/remotes/origin/${branch}`);
  const from = JSON.parse(git('show', `${tip}:package.json`)).version;
  const version = nextVersion(from, ask);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-release-'));
  const tree = path.join(scratch, 'tree');
  try {
    git('worktree', 'add', '-q', '--detach', tree, tip);
    const files = bump(version, { root: tree });
    gitAt(tree, 'commit', '-q', '-m', `chore: bump version to ${version}`, '--', ...files);
    // Never forced: when the branch moved since the fetch, git refuses and nothing is released.
    gitAt(tree, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`);
    return { from, version, branch, sha: gitAt(tree, 'rev-parse', '--short', 'HEAD') };
  } finally {
    if (fs.existsSync(tree)) git('worktree', 'remove', '--force', tree);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main ?? process.argv[1]?.endsWith('release-version.mjs')) {
  try {
    const done = releaseVersion({ cwd: process.cwd(), ask: process.argv[2] });
    console.log(`version ${done.from} -> ${done.version}, pushed to ${done.branch} at ${done.sha}`);
    console.log('GitHub is building the Rune deck. When the release PR is green, merge it, then run: pilot update');
  } catch (err) {
    console.error(`not released: ${firstLine(err)}`);
    process.exitCode = 1;
  }
}
