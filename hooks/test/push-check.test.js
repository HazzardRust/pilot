#!/usr/bin/env node
/**
 * push-check S1: git runs the personal text scan before a push, in both shells, and the guard refuses what would skip it.
 * Every push is a real one, to a bare remote in a temp folder; the name in the personal line is made up and the path is
 * built from parts. This file's own environment is a pilot session's, so `decide` and each shell see the check setting.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { pushCheckEnv, withoutPushCheck, pushCheckGap, SCAN_MS } = require('../push-check.js');
const { decide } = require('../shell-write-guard.js');
const { isWindows } = require('../lib/platform.js');

const ROOT = path.join(__dirname, '..', '..');
const NAME = 'marwick';
const FOLDER = ['C:', 'Users', NAME, 'notes'].join('/');
const PLAIN = withoutPushCheck(process.env);
Object.assign(process.env, pushCheckEnv(PLAIN));

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'push-check-')));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: PLAIN, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
const slash = (p) => p.replace(/\\/g, '/');

const BASH = isWindows() ? path.join(git(__dirname, '--exec-path'), '..', '..', '..', 'bin', 'bash.exe') : 'bash';
const POWERSHELL = isWindows() ? 'powershell.exe' : 'pwsh';
const hasPowerShell = !spawnSync(POWERSHELL, ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true }).error;
const SHELLS = [['Bash', (command) => [BASH, ['-c', command]]]];
if (hasPowerShell) SHELLS.push(['PowerShell', (command) => [POWERSHELL, ['-NoProfile', '-Command', `${command}; exit $LASTEXITCODE`]]]);
else console.log('no PowerShell here: its cases are skipped');

/** What `command` gives in `shell`, run as an agent's session runs it. */
function shellRun([, argv], command, cwd, env = process.env) {
  const [file, args] = argv(command);
  const { status, stdout, stderr } = spawnSync(file, args, { cwd, env, encoding: 'utf8', windowsHide: true });
  return { status, said: stdout + stderr };
}

let made = 0;
/** A repository whose bare remote holds `main`, on `feat/x` with one commit of `text` in a.md not pushed yet. */
function repo(text) {
  const dir = path.join(tmp, `r${made++}`);
  const bare = `${dir}.git`;
  git(tmp, 'init', '-q', '--bare', bare);
  git(tmp, 'init', '-q', '-b', 'main', dir);
  for (const [key, value] of [['user.name', 'T'], ['user.email', 't@example.com'], ['push.default', 'current'], ['core.autocrlf', 'false']]) git(dir, 'config', key, value);
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'start');
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  git(dir, 'checkout', '-q', '-b', 'feat/x');
  add(dir, `first\n${text}\n`, 'add a');
  return { dir, bare };
}
function add(dir, text, message) {
  fs.writeFileSync(path.join(dir, 'a.md'), text);
  git(dir, 'add', 'a.md');
  git(dir, 'commit', '-q', '-m', message);
}
const refs = (bare) => git(bare, 'for-each-ref', '--format=%(refname) %(objectname)');
const personal = () => repo(`see ${FOLDER}`);
const clean = () => repo('nothing of anyone');

const ask = (tool, command, cwd) => decide({ agent_type: 'pilot:pilot-implementer', agent_id: 'a1', tool_name: tool, cwd, tool_input: { command } });
const reasonOf = (out) => (out ? out.hookSpecificOutput.permissionDecisionReason : 'let through');

/** Pushes with git itself, and answers what it said, once nothing has reached the remote. */
function refusedPush({ dir, bare }, env = process.env, args = ['push', 'origin', 'HEAD']) {
  const before = refs(bare);
  const { status, stderr } = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8', windowsHide: true });
  assert.strictEqual(status, 1, stderr);
  assert.strictEqual(refs(bare), before, 'nothing reached the remote');
  return stderr;
}

/** A hook that keeps what it was given in `<name>` beside the repository and exits with `code`. */
function ownHook(folder, seen, code) {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'pre-push'), `#!/bin/sh\n{ echo "$1 $2"; cat; } > '${slash(seen)}'\nexit ${code}\n`, { mode: 0o755 });
}

test('a push that holds personal text is refused in both shells, its line named and its text not', () => {
  for (const shell of SHELLS) {
    const { dir, bare } = personal();
    const before = refs(bare);
    assert.strictEqual(ask(shell[0], 'git push origin HEAD', dir), null);
    const { status, said } = shellRun(shell, 'git push origin HEAD', dir);
    assert.strictEqual(status, 1, said);
    assert.match(said, /a\.md:2 user folder/, shell[0]);
    assert.ok(!said.includes(NAME), 'the text itself is not repeated');
    assert.strictEqual(refs(bare), before);
  }
});

for (const shell of SHELLS) {
  test(`a clean push goes through however it is written, from ${shell[0]}`, () => {
    const { dir, bare } = clean();
    const forms = [
      [`cd '${slash(dir)}'; git push`, tmp], ['git fetch -q origin; git push', dir], ['git commit -q --allow-empty -m more; git push', dir],
      ['git push --all origin', dir], ['git tag v1; git tag -a -m said v2; git push origin HEAD --tags', dir],
    ];
    for (const [command, cwd] of forms) {
      git(dir, 'commit', '-q', '--allow-empty', '-m', 'next');
      assert.strictEqual(ask(shell[0], command, cwd), null, command);
      const { status, said } = shellRun(shell, command, cwd);
      assert.strictEqual(status, 0, `${command}: ${said}`);
      assert.ok(refs(bare).includes(`refs/heads/feat/x ${git(dir, 'rev-parse', 'HEAD')}`), command);
    }
    assert.match(refs(bare), /refs\/tags\/v2 /);
  });
}

test('the commit that is sent is read, however its source is written', () => {
  const { dir, bare } = personal();
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'on main now');
  assert.match(refusedPush({ dir, bare }, process.env, ['push', 'origin', 'HEAD^{/on main now}:refs/heads/x']), /a\.md:2 user folder/);
});

test('a deletion is not read, and a push to a path reads all it sends', () => {
  const { dir, bare } = personal();
  git(dir, 'push', '-q', 'origin', 'main:old');
  execFileSync('git', ['push', '-q', 'origin', ':old'], { cwd: dir, stdio: 'pipe' });
  assert.ok(!refs(bare).includes('refs/heads/old'));
  assert.match(refusedPush({ dir, bare }, process.env, ['push', slash(bare), 'HEAD:refs/heads/x']), /a\.md:2 user folder/);
});

test("the repository's own hook gets the same input and still decides", () => {
  const { dir, bare } = clean();
  const shas = [git(dir, 'rev-parse', 'HEAD'), '0'.repeat(40)];
  for (const place of ['.git/hooks', 'own-hooks']) {
    if (place === 'own-hooks') git(dir, 'config', 'core.hooksPath', 'own-hooks');
    const seen = path.join(tmp, `seen-${made++}`);
    for (const code of [1, 0]) {
      ownHook(path.join(dir, place), seen, code);
      const branch = `refs/heads/${path.basename(place)}`;
      const args = ['push', 'origin', `HEAD:${branch}`];
      if (code === 1) refusedPush({ dir, bare }, process.env, args);
      else execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
      assert.strictEqual(fs.readFileSync(seen, 'utf8'), `origin ${bare}\nHEAD ${shas[0]} ${branch} ${shas[1]}\n`.replace(bare, git(dir, 'remote', 'get-url', 'origin')), place);
    }
  }
});

test('nothing of the repository changes, a plain environment starts no check, and a setting of the user stays', () => {
  const { dir, bare } = personal();
  const bytes = () => [fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8'), fs.readdirSync(path.join(dir, '.git', 'hooks'))];
  const before = bytes();
  refusedPush({ dir, bare });
  assert.deepStrictEqual(bytes(), before);
  const trace = path.join(tmp, 'plain-trace');
  execFileSync('git', ['push', '-q', 'origin', 'HEAD'], { cwd: dir, env: { ...PLAIN, GIT_TRACE: trace }, stdio: 'pipe' });
  assert.ok(!fs.readFileSync(trace, 'utf8').includes('push-check.js'), 'a plain push starts no check');

  const theirs = { ...PLAIN, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'pilot.allow-text', GIT_CONFIG_VALUE_0: FOLDER };
  const session = { ...theirs, ...pushCheckEnv(theirs) };
  assert.deepStrictEqual({ ...session, ...pushCheckEnv(session) }, session, 'set twice, it is there once');
  assert.deepStrictEqual(withoutPushCheck(session), theirs);
  const allowed = personal();
  execFileSync('git', ['push', '-q', 'origin', 'HEAD'], { cwd: allowed.dir, env: session, stdio: 'pipe' });
  assert.ok(refs(allowed.bare).includes('feat/x'), "the user's own setting counts");
});

test('a check that fails, hangs or is gone refuses the push on one line', () => {
  assert.strictEqual(SCAN_MS, 45000);
  /** A copy of the check beside a scan of our own, its limit shortened. */
  const copy = (name, scan) => {
    const file = path.join(tmp, name, 'hooks', 'push-check.js');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.mkdirSync(path.join(tmp, name, 'scripts'));
    fs.writeFileSync(file, fs.readFileSync(path.join(ROOT, 'hooks', 'push-check.js'), 'utf8').replace(`= ${SCAN_MS};`, '= 1000;'));
    fs.writeFileSync(path.join(tmp, name, 'scripts', 'personal.mjs'), scan);
    return { file, env: { ...PLAIN, ...require(file).pushCheckEnv(PLAIN) } };
  };
  const pushed = clean();
  const said = (env) => refusedPush(pushed, env).trim().split(/\r?\n/).filter((line) => !/^error: failed to push/.test(line));
  const threw = said(copy("it's broken", 'throw new Error("no scan");').env);
  assert.strictEqual(threw.length, 1, threw.join('|'));
  assert.match(threw[0], /^Nothing pushed, it could not be read for personal text/);
  assert.deepStrictEqual(said(copy('hangs', 'setInterval(() => {}, 1000);').env), ['Nothing pushed, it could not be read for personal text: the check took longer than 1 seconds.']);
  const gone = copy('gone', '');
  fs.rmSync(gone.file);
  const lines = said(gone.env);
  assert.strictEqual(lines.length, 1, lines.join('|'));
  assert.match(lines[0], /pilot was updated.*pilot start/);
});

test("the command the refusal gives skips only the repository's own hook", () => {
  for (const shell of SHELLS) {
    for (const [{ dir, bare }, goes] of [[clean(), true], [personal(), false]]) {
      ownHook(path.join(dir, '.git', 'hooks'), path.join(tmp, 'refuses'), 1);
      const before = refusedPush({ dir, bare }) && refs(bare);
      const reason = reasonOf(ask(shell[0], 'git commit -q --allow-empty -m "not --no-verify"; git push --no-verify origin HEAD', dir));
      const command = reason.split('\n')[1];
      assert.match(command, /-m "not --no-verify"; git -c core\.hooksPath=\/dev\/null push +origin HEAD$/);
      assert.strictEqual(ask(shell[0], command, dir), null, command);
      const { status, said } = shellRun(shell, command, dir);
      assert.strictEqual(status, goes ? 0 : 1, said);
      if (goes) assert.ok(refs(bare).includes(`refs/heads/feat/x ${git(dir, 'rev-parse', 'HEAD')}`));
      else assert.deepStrictEqual([refs(bare), /a\.md:2 user folder/.test(said)], [before, true], said);
    }
  }
});

test('an agent allows no text itself, and the user does', () => {
  const pushed = personal();
  for (const tool of ['Bash', 'PowerShell']) {
    for (const command of ['git config --local --add pilot.allow-text x', 'git -C . config Pilot.Allow-Text x']) assert.match(reasonOf(ask(tool, command, pushed.dir)), /Only the user/, `${tool}: ${command}`);
    assert.strictEqual(ask(tool, 'git config user.name T', pushed.dir), null);
  }
  assert.match(refusedPush(pushed, process.env, ['-c', `pilot.allow-text=${FOLDER}`, 'push', 'origin', 'HEAD']), /a\.md:2 user folder/);
  git(pushed.dir, 'config', 'pilot.allow-text', FOLDER);
  execFileSync('git', ['push', '-q', 'origin', 'HEAD'], { cwd: pushed.dir, stdio: 'pipe' });
  assert.ok(refs(pushed.bare).includes('feat/x'));
});

test("a tag's own message is read", () => {
  const { dir, bare } = clean();
  git(dir, 'tag', 'light');
  git(dir, 'tag', '-a', '-m', 'said\n\nfine', 'whole');
  execFileSync('git', ['push', '-q', 'origin', 'light', 'whole'], { cwd: dir, stdio: 'pipe' });
  git(dir, 'tag', '-a', '-m', `said\n\nsee ${FOLDER}`, 'v1');
  git(dir, 'tag', '-a', '-m', 'outer', 'around', 'v1');
  for (const name of ['v1', 'around']) {
    const said = refusedPush({ dir, bare }, process.env, ['push', 'origin', name]);
    assert.match(said, /tag v1:3 user folder/);
    assert.ok(!said.includes(NAME));
  }
  git(dir, 'tag', 'file', git(dir, 'rev-parse', 'HEAD:a.md'));
  assert.match(refusedPush({ dir, bare }, process.env, ['push', 'origin', 'file']), /leads to no commit/);
});

test('a gap says what to do', (t) => {
  const { dir } = clean();
  assert.strictEqual(pushCheckGap(dir), null);
  assert.strictEqual(pushCheckGap(tmp), null, 'outside a repository git refuses the push itself');
  assert.match(pushCheckGap(dir, PLAIN), /`pilot start`/);
  assert.match(pushCheckGap(tmp, PLAIN), /`pilot start`/);
  // Node under git's name, answering as git 2.53 does.
  const old = path.join(tmp, 'old');
  fs.mkdirSync(old);
  fs.copyFileSync(process.execPath, path.join(old, isWindows() ? 'git.exe' : 'git'));
  fs.writeFileSync(path.join(old, 'answer.cjs'), 'process.stderr.write("error: unknown subcommand: `list\'\\n"); process.exit(129);');
  const env = { ...process.env, NODE_OPTIONS: `--require "${slash(path.join(old, 'answer.cjs'))}"` };
  for (const name of Object.keys(env)) if (name.toUpperCase() === 'PATH') env[name] = old;
  assert.match(pushCheckGap(dir, env), /2\.54/);
  git(dir, 'config', 'hook.pre-push.enabled', 'false');
  assert.match(pushCheckGap(dir), /turns its push hooks off/);
  for (const tool of ['Bash', 'PowerShell']) {
    assert.match(reasonOf(ask(tool, 'git push', dir)), /turns its push hooks off/);
    assert.match(reasonOf(ask(tool, `git -C '${slash(dir)}' push`, tmp)), /turns its push hooks off/);
  }
  t.diagnostic('an old git is a stand-in that answers as 2.53 does');
});
