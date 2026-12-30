/**
 * Compact or clear, and why (compaction-trial L1, L4; ADR NNNN): the one place that holds the two limits and the
 * switch. The look (`deck/run-look.mjs`) asks once per hand-off; every answer but `compact` is today's clear, so
 * whatever cannot be read here ends in a clear.
 */

import { execFileSync } from 'node:child_process';
import os from 'node:os';

import { marksFor } from '../hooks/context-size-guard.js';
import { windowFor } from '../hooks/lib/model-windows.js';
import { isIdleHandoff } from './run-claim.mjs';
import { compactionsIn } from './transcripts.mjs';

/** Compactions one session may hold, Claude Code's own among them: a summary of a summary loses more (L1, A7). */
export const MAX_COMPACTIONS = 2;

/** The most tokens the last compaction may have left, at the first model call after it, for another one (A2). */
export const LEFT_LIMIT = 100_000;

/** The switch (A6), in any git config scope: `on` or `off`; unset is on. */
export const SWITCH_KEY = 'pilot.compaction';

/** Why the switch says no, or null when it is on. Run from the home folder, so no `git` planted in `repo` is found first. */
function switchedOff(repo) {
  let value;
  try {
    value = execFileSync('git', ['-C', repo, 'config', '--get', SWITCH_KEY], {
      cwd: os.homedir(), encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch (err) {
    return err.status === 1 ? null : `${SWITCH_KEY} could not be read`;
  }
  if (value === 'on') return null;
  return value === 'off' ? `${SWITCH_KEY} is off` : `${SWITCH_KEY} is neither on nor off`;
}

const clear = (why) => ({ act: 'clear', why });

/**
 * What this hand-off's session gets, from its own transcript. `nth` is the number this compaction will have in it, and
 * `left` the last one's left size, for the look's log (A13): null before a first.
 */
export function resetFor({ transcript, handoff, repo }) {
  if (handoff.next) return clear('it starts the next ticket');
  if (isIdleHandoff(handoff.id)) return clear('idle');
  const off = switchedOff(repo);
  if (off) return clear(off);
  const seen = compactionsIn(transcript);
  if (!seen) return clear('transcript unreadable');
  const { n, left, size, model } = seen;
  if (n >= MAX_COMPACTIONS) return clear(`${n} compactions already, the last left ${left ?? 'an unread size'}`);
  if (n > 0 && left === null) return clear('the last compaction left an unread size');
  if (left > LEFT_LIMIT) return clear(`left ${left}`);
  if (size === null) return clear('no size in the transcript');
  if (size < marksFor(windowFor(model)).advisory) return clear(`${size} is under the advisory mark`);
  return { act: 'compact', nth: n + 1, left };
}
