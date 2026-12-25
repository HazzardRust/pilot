#!/usr/bin/env node
/**
 * private-run-files S6, spec 5: a pilot lane's `git push` is read for personal text before it runs, and one that
 * cannot be read is refused with the reason. Each repository is a temp one with a scratch bare remote; the name in
 * the personal line is made up and the path is built from parts.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { decide } = require('../shell-write-guard.js');

const HOOK = path.join(__dirname, '..', 'shell-write-guard.js');
const NAME = 'marwick';
const FOLDER = ['C:', 'Users', NAME, 'notes'].join('/');
const lane = { agent_type: 'pilot:pilot-implementer', agent_id: 'a1', tool_name: 'Bash' };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'push-personal-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
const slash = (p) => p.replace(/\\/g, '/');

/** A clone of a scratch bare remote with `main` pushed, then one commit of `text` in a.md on `feat/x`. */
function clone(name, text) {
  const bare = path.join(tmp, `${name}.git`);
  const dir = path.join(tmp, name);
  git(tmp, 'init', '-q', '--bare', bare);
  git(tmp, 'init', '-q', '-b', 'main', dir);
  git(dir, 'config', 'user.name', 'T');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'start');
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  git(dir, 'checkout', '-q', '-b', 'feat/x');
  fs.writeFileSync(path.join(dir, 'a.md'), `first\n${text}\n`);
  git(dir, 'add', 'a.md');
  git(dir, 'commit', '-q', '-m', 'add a');
  return dir;
}

const personal = clone('personal', `see ${FOLDER}`);
const clean = clone('clean', 'nothing of anyone');
const call = (command, cwd, extra) => decide({ ...lane, cwd, tool_input: { command }, ...extra });
const reasonOf = (out) => (out ? out.hookSpecificOutput.permissionDecisionReason : 'let through');

test('a push that holds a personal path is refused, its line named and its text not', () => {
  const at = slash(personal);
  const forms = [
    [personal, 'git push'], [personal, 'git push -q -u origin feat/x'], [personal, 'git push origin HEAD:refs/heads/new 2>&1 | tail -3'],
    [personal, 'git push origin +feat/x:$TARGET'], [personal, 'timeout 60 git push origin HEAD'], [personal, 'bash -c "git push origin HEAD"'],
    [personal, `git push ${slash(path.join(tmp, 'clean.git'))} feat/x`], [personal, 'git status --short; git -c a.b=c push'],
    [clean, `git -C ${at} push`], [clean, `cd ${at} && { git push -q; }`], [clean, `cd ${slash(tmp)} && cd personal && git push`],
    [tmp, 'git -C personal push origin main feat/x'],
  ];
  for (const [cwd, command] of forms) {
    const out = call(command, cwd);
    assert.strictEqual(out && out.hookSpecificOutput.permissionDecision, 'deny', command);
    assert.ok(reasonOf(out).includes('a.md:2 user folder'), `${command}: ${reasonOf(out)}`);
    assert.ok(!reasonOf(out).includes(NAME), `${command}: the text itself is not repeated`);
  }
});

test('a clean push runs, and so does a call that sends nothing', () => {
  for (const command of ['git push', 'git push -u origin feat/x', 'git push origin main']) assert.strictEqual(call(command, clean), null, command);
  const idle = ['git push origin --delete feat/x', 'git push -d origin feat/x', 'git push origin :feat/x', 'git push --dry-run', 'git push --repo origin --dry-run', 'echo "git push"',
    'git stash push -m x', 'git log --grep push', 'git commit -m "push it"'];
  for (const command of idle) assert.strictEqual(call(command, personal), null, command);
  assert.strictEqual(call('git push', personal, { agent_type: 'other', agent_id: undefined }), null, "another plugin's session is not pilot's");
});

test('a push that cannot be read is refused, and says why', () => {
  const cases = [
    [tmp, 'git push', /not a git repository/], [clean, 'git push origin no-such-branch', /could not be read/],
    [clean, 'git push origin "$BRANCH"', /write the branch out/], [clean, 'cd "$DIR" && git push', /git -C <folder> push/],
    [clean, '(cd ../personal && git status); git push', /git -C <folder> push/], [clean, 'git --git-dir ../personal/.git push', /git -C <folder> push/],
    [clean, 'git push --all', /each branch by name/], [clean, 'git push origin --tags', /each branch by name/],
  ];
  for (const [cwd, command, why] of cases) {
    const out = call(command, cwd);
    assert.strictEqual(out && out.hookSpecificOutput.permissionDecision, 'deny', command);
    assert.match(reasonOf(out), why, command);
  }
});

test('a commit and its push in one call are refused, since the commit is not there to read yet', () => {
  for (const command of ['git commit -qm x && git push', 'git merge main; git push origin HEAD', 'bash -c "git commit -m x && git push"',
    'git update-ref refs/heads/feat/x HEAD~1 && git push', 'git branch -f b HEAD; git push origin b', 'git fetch origin main:b && git push origin b']) {
    assert.match(reasonOf(call(command, clean)), /a call of its own/, command);
  }
  assert.strictEqual(call('git add a.md && git push', clean), null, 'staging moves no commit');
  assert.strictEqual(call('git push && git checkout main', clean), null, 'a move after the push');
});

test('a fetch or a branch listing before a push moves nothing, and one that may write a branch is refused', () => {
  // In one call, since each push read is a dozen processes.
  const harmless = ['git fetch', 'git fetch -q --prune origin', 'git fetch origin main', 'git fetch origin +main:refs/remotes/origin/main', 'git branch', 'git branch --show-current',
    'git branch -vv', "git branch -a --list 'feat/*'", 'git branch --contains HEAD', 'git push'].join(' && ');
  assert.strictEqual(call(harmless, clean), null);
  assert.match(reasonOf(call(harmless, personal)), /a\.md:2 user folder/);
  for (const command of ['git fetch origin main:b', 'git fetch . HEAD:refs/heads/b', 'git fetch origin $REF', 'git fetch --refmap=x origin main', 'echo main:b | git fetch --stdin origin', 'git branch b HEAD',
    'git branch --force b', 'git branch -M b', 'git branch -C a b', 'git branch -D b', 'git branch -r -d origin/b', 'git branch -u other/b', 'git branch -v b', 'git branch $ARGS']) {
    assert.match(reasonOf(call(`${command} && git push`, clean)), /a call of its own/, command);
  }
});

/** A commit message as Claude writes one: a heredoc in a `$(…)` in double quotes. */
const said = (body, delim = "'EOF'") => `"$(cat <<${delim}\n${body}\nEOF\n)"`;

test('what a message holds hides no push after it', () => {
  for (const body of ['fix 5" disk', 'a "note # one" more', "it's (open", 'plain']) {
    assert.match(reasonOf(call(`git commit -qm ${said(body)} && git push`, clean)), /moves the branch first/, body);
    assert.match(reasonOf(call(`echo ${said(body)} && git push`, personal)), /a\.md:2 user folder/, body);
    assert.strictEqual(call(`git commit -qm ${said(`${body}, then git push`)}`, personal), null, body);
  }
});

test('a push in backticks is read, and one a text feeds to a shell is refused', () => {
  for (const command of ['`git push`', 'X=`git push origin HEAD`', 'echo "sent `git push`"', 'echo `echo \\`git push\\``', 'cat <<EOF\n`git push`\nEOF']) {
    assert.ok(reasonOf(call(command, personal)).includes('a.md:2 user folder'), `${command}: ${reasonOf(call(command, personal))}`);
  }
  assert.match(reasonOf(call('git -C `pwd` push', personal)), /not written out/, 'a backtick before the verb hides no push');
  const write = call('echo `date` > a.md', personal);
  assert.ok(reasonOf(write).includes('a.md'), `a write after a backtick is still seen: ${reasonOf(write)}`);
  for (const command of ['eval "git push"', 'eval git push origin HEAD', 'echo HEAD | xargs git push origin', "echo x | xargs -I{} sh -c 'git push'", 'bash <<EOF\ngit push\nEOF', "sh -s <<'EOF'\ngit push\nEOF",
    'bash <<< "git push"', 'cat <<EOF | bash\ngit push\nEOF', 'echo "git push" | sh',
    `eval '"git" push'`, `eval '"C:/Program Files/Git/bin/git.exe" push origin HEAD'`, "bash <<'EOF'\n\"git\" push\nEOF", `echo '"/usr/bin/git" push' | sh`]) {
    assert.match(reasonOf(call(command, clean)), /from a text this check does not read/, command);
  }
  for (const command of ['echo `date`', "echo 'a `git push` in words'", 'cat <<EOF\ngit push\nEOF', 'git diff --name-only | xargs grep push', 'git ls-files | xargs grep -n "git push"', 'bash -n hooks/git-push.sh', 'eval "$(cat env)"', 'bash <<EOF\ngit status\nEOF']) {
    assert.strictEqual(call(command, personal), null, command);
  }
});

test('a push inside a quoted substitution is read, and one only written about is not', () => {
  for (const command of ['echo "$(git push)"', 'echo "a $(echo "$(git push)") b"', 'cat <<< "$(git push)"', 'cat <<EOF\n$(git push)\nEOF', `echo ${said('$(git push)', 'EOF')}`]) {
    assert.match(reasonOf(call(command, personal)), /a\.md:2 user folder/, command);
  }
  for (const command of [`echo ${said('$(git push)')}`, 'cat <<EOF\n\\$(git push)\nEOF', 'echo "\\$(git push)"', 'echo "$((1 + 2)) git push"']) assert.strictEqual(call(command, personal), null, command);
});

test('a quote that does not close is refused where the call names a push', () => {
  for (const command of ["echo 'it && git push", 'echo "a && git push', 'echo "$(echo a && git push']) assert.match(reasonOf(call(command, clean)), /does not close/, command);
  assert.strictEqual(call("echo 'it", clean), null);
});

test('a push whose folder, branch or remote git takes from elsewhere is refused', () => {
  const at = slash(personal);
  for (const command of [`GIT_DIR=${at}/.git git push`, `export GIT_DIR=${at}/.git && git push`, `GIT_DIR=${at}/.git git -C ${slash(clean)} push`, `env -C ${at} git push`, `env --chdir=${at} git push`, `env --chdir ${at} git push`, `env -C ${at} bash -c 'git push'`]) {
    assert.match(reasonOf(call(command, clean)), /git -C <folder> push/, command);
  }
  for (const command of ['git push origin :', 'git push origin +:', 'git push --follow-tags']) assert.match(reasonOf(call(command, clean)), /each branch by name/, command);
  for (const command of ['git push --repo=origin', 'git push --repo origin']) assert.match(reasonOf(call(command, clean)), /name its remote/, command);
  // An empty `$E` makes git take the next word as the option's value, so what follows it is not read as a flag.
  for (const command of ['git push --repo $E --delete origin main', 'git push -o $E --dry-run origin main']) assert.match(reasonOf(call(command, clean)), /option's value is not written out/, command);
  assert.match(reasonOf(call('git push', tmp)), /its remote could not be read: fatal: not a git repository/);
});

test('a lane may not allow a text itself', () => {
  for (const command of ['git config --local --add pilot.allow-text x', `git -C ${slash(clean)} config Pilot.Allow-Text x`, 'bash -c "git config pilot.allow-text x"']) {
    assert.match(reasonOf(call(command, clean)), /Only the user/, command);
  }
  assert.strictEqual(call('git config user.name T', clean), null);
});

test('the hook has longer to run than it gives a scan', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks.json'), 'utf8'));
  const [entry] = hooks.PreToolUse.filter((each) => each.id === 'pre:bash:shell-write-guard');
  assert.ok(entry.hooks[0].timeout * 1000 > require('../shell-write-guard.js').SCAN_MS, 'a killed hook lets the push run');
  const run = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ ...lane, cwd: personal, tool_input: { command: 'git push' } }), encoding: 'utf8' });
  assert.match(run.stdout, /a\.md:2 user folder/);
});
