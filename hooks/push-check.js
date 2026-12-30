#!/usr/bin/env node
/**
 * The push check (push-check L2-L4): git itself runs pilot's personal text scan just before a push, in a pilot session
 * only, whatever shell or script pushes. Git 2.54 takes a hook from its settings, and the session's environment carries
 * the settings (`GIT_CONFIG_*`), so nothing of the repository changes and its own push hook still runs.
 *
 * Git runs this file as `<node> <file> <remote> <url>`, with `<local ref> <sha> <remote ref> <sha>` a line on stdin.
 * It exits 1 for personal text and for whatever keeps the scan from answering: what has left cannot be taken back.
 */

'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const NAME = 'pilot-personal';
const PERSONAL = path.join(__dirname, '..', 'scripts', 'personal.mjs');
/** How long the scan of one push may take. */
const SCAN_MS = 45000;

/** One word for `sh`, which runs the setting's command on Windows too. */
const quoted = (file) => `'${file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
/** What git runs. It looks for the file first: an update can take the old version's folder away under an open session. */
const command = () => `[ -f ${quoted(__filename)} ] || { echo 'Nothing pushed: pilot was updated, so its check for personal text is gone. Open this session again with pilot start.' >&2; exit 1; }; ${quoted(process.execPath)} ${quoted(__filename)}`;

/** The settings `env` gives git by `GIT_CONFIG_COUNT`, less the check's own, as `[key, value]`. */
function userSettings(env) {
  const all = Array.from({ length: Number.parseInt(env.GIT_CONFIG_COUNT, 10) || 0 }, (_, at) => [env[`GIT_CONFIG_KEY_${at}`], env[`GIT_CONFIG_VALUE_${at}`]]);
  return all.filter(([key]) => !String(key).toLowerCase().startsWith(`hook.${NAME}.`));
}

/** `settings` as the variables git reads; none at all for no settings. */
function asEnv(settings) {
  if (settings.length === 0) return {};
  return Object.fromEntries([['GIT_CONFIG_COUNT', String(settings.length)], ...settings.flatMap(([key, value], at) => [[`GIT_CONFIG_KEY_${at}`, key], [`GIT_CONFIG_VALUE_${at}`, value]])]);
}

/** The `GIT_CONFIG_*` variables that make git run the check: the user's settings kept, the check's replaced or added. */
const pushCheckEnv = (env) => asEnv([...userSettings(env), [`hook.${NAME}.event`, 'pre-push'], [`hook.${NAME}.command`, command()], [`hook.${NAME}.enabled`, 'true']]);

/** Whether `env` carries the check's settings, as a session `pilot start` or the deck opened does. */
const hasPushCheck = (env) => userSettings(env).length < Number(env.GIT_CONFIG_COUNT || 0);

/** A copy of `env` without the check's settings, the user's renumbered. */
const withoutPushCheck = (env) => ({ ...Object.fromEntries(Object.entries(env).filter(([name]) => !/^GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+)$/.test(name))), ...asEnv(userSettings(env)) });

/** Why git would not run the check for a push from `cwd`, and what to do, on one line; null when it will. */
function pushCheckGap(cwd, env = process.env) {
  const ask = (...args) => spawnSync('git', args, { cwd, env, encoding: 'utf8', timeout: 5000, windowsHide: true });
  const { error, status, stdout, stderr } = ask('hook', 'list', 'pre-push');
  if (error) return `git could not be asked whether it checks a push for personal text (${error.message}): push again.`;
  if (stdout.split(/\r?\n/).includes(NAME)) return null;
  if (stdout.includes(NAME)) return 'this repository turns its push hooks off, so git would skip the check for personal text. The user turns them on with `git config --unset hook.pre-push.enabled`.';
  if (status === 129 || /not a git command|unknown (?:subcommand|option|switch)/.test(stderr)) return 'pilot checks a push for personal text through git 2.54 or newer, and this git is older. The user has to update git.';
  // Outside a repository git lists no hook, and a push there goes nowhere.
  if (hasPushCheck(env) && ask('rev-parse', '--git-dir').status !== 0) return null;
  return 'this session was not opened by `pilot start`, or before pilot was updated, so git does not check a push for personal text. The user opens it again with `pilot start`.';
}

/** Why the push git describes on `stdin` is refused, or null. */
function refusal(remote, stdin) {
  const sent = stdin.split('\n').filter(Boolean).map((line) => line.split(' ').at(-3) ?? line).filter((sha) => !/^0+$/.test(sha)); // from the end: a local ref may hold spaces
  if (sent.length === 0) return null; // only deletions, or nothing new
  const env = withoutPushCheck(process.env);
  delete env.GIT_CONFIG_PARAMETERS; // so `git -c pilot.allow-text=…` allows nothing
  const run = spawnSync(process.execPath, [PERSONAL, `${remote}/*`, ...new Set(sent)], { env, encoding: 'utf8', timeout: SCAN_MS, windowsHide: true });
  if (run.status === 0) return null;
  if (run.status === 1 && run.stdout) return `it holds personal text:\n${run.stdout.trim()}\nEach is in a commit or a tag not pushed yet: change that one, since a later commit that takes the line out still sends it.`;
  const why = { ETIMEDOUT: `the check took longer than ${SCAN_MS / 1000} seconds`, ENAMETOOLONG: 'too many branches at once, push fewer at a time', E2BIG: 'too many branches at once, push fewer at a time' };
  return `it could not be read for personal text: ${(run.error && (why[run.error.code] || run.error.message)) || run.stderr.trim().split('\n')[0] || 'the check stopped'}.`;
}

module.exports = { pushCheckEnv, withoutPushCheck, hasPushCheck, pushCheckGap, SCAN_MS };

if (require.main === module) {
  let why;
  try {
    why = refusal(process.argv[2], fs.readFileSync(0, 'utf8'));
  } catch (err) {
    why = `it could not be read for personal text: ${err.message}.`;
  }
  if (why !== null) process.stderr.write(`Nothing pushed, ${why}\n`);
  process.exitCode = why === null ? 0 : 1;
}
