#!/usr/bin/env node
/**
 * push-check S1, the word check (spec 8): a pilot lane's `git push` whose own words would skip git's check for personal
 * text is refused, in Bash and PowerShell, and a text that only mentions one is not. The rest is in push-check.test.js.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { pushCheckEnv } = require('../push-check.js');
const { decide } = require('../shell-write-guard.js');

Object.assign(process.env, pushCheckEnv(process.env)); // as in a pilot session, so no push here has a gap
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-personal-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
execFileSync('git', ['init', '-q', dir]);

const lane = { agent_type: 'pilot:pilot-implementer', agent_id: 'a1', cwd: dir };
const call = (tool, command, extra) => decide({ ...lane, tool_name: tool, tool_input: { command }, ...extra });
const reasonOf = (out) => (out ? out.hookSpecificOutput.permissionDecisionReason : 'let through');

test('skipping the check is refused in both shells, and only mentioning it is not', () => {
  const both = ['git push --no-verify', 'git push --no-ver origin HEAD', 'git push origin HEAD --no-verify; git status', 'git -c hook.pre-push.enabled=false push',
    'git -c hook.pilot-personal.command=true push', 'git --config-env=hook.pilot-personal.enabled=X push', 'git config hook.pre-push.enabled false; git push'];
  const refused = {
    Bash: [...both, 'GIT_CONFIG_COUNT=0 git push', 'unset GIT_CONFIG_COUNT; git push', 'export GIT_CONFIG_COUNT=0 && git push', 'env -u GIT_CONFIG_COUNT git push', 'env -i git push',
      "GIT_CONFIG_COUNT=0 bash -c 'git push origin HEAD'", "export GIT_CONFIG_COUNT=0; bash -c 'git push origin HEAD'", "env -i bash -c 'git push'", 'sudo git push', 'sudo -u me git push origin HEAD', "sudo bash -c 'git push'",
      'bash -c "git push --no-verify"', 'cd sub && timeout 60 git push --no-verify', 'if true; then git push --no-verify; fi', 'X=$(git push --no-verify)', "git commit -m $'don\\'t' && git push --no-verify", 'git commit -m `date` && git push --no-verify'],
    PowerShell: [...both, '$env:GIT_CONFIG_COUNT = 0; git push', "$env:GIT_CONFIG_COUNT='0'; git push", 'Remove-Item Env:\\GIT_CONFIG_COUNT; git push', "[Environment]::SetEnvironmentVariable('GIT_CONFIG_COUNT', '0'); git push",
      '& "C:\\Program Files\\Git\\cmd\\git.exe" push --no-verify', 'if ($?) { git push --no-verify }', 'if ($?) {git push --no-verify}', '$out = git push --no-verify', 'git push `\r\n  --no-verify', 'git -C C:\\x\\ push --no-verify'],
  };
  const words = 'git push --no-verify and GIT_CONFIG_COUNT=0';
  const mentioned = {
    Bash: [`git commit -m "${words}" && git push`, `git commit -m "$(cat <<'EOF'\n${words}\nEOF\n)"; git push`, `git commit -F - <<'EOF'\n${words}\nEOF\ngit push`, 'grep -rn -- --no-verify . ; git push',
      'git log --grep=--no-verify && git push', 'git push -c 2>&1 | grep -e --no-verify', 'git commit --no-verify -m x; git push', 'git -c core.hooksPath=/dev/null push', 'unset GIT_CONFIG_COUNT; git status', 'sudo apt install x; git push', 'command -v sudo; git push'],
    PowerShell: [`git commit -m "${words}"; git push`, `git commit -m @'\nit's "${words}\n'@\ngit push`, `git commit -m @"\nsay \`"${words}\n"@; git push`, "Select-String -Pattern '--no-verify' a.md; git push",
      'git commit --no-verify -m x; git push', 'git -c core.hooksPath=/dev/null push'],
  };
  for (const tool of ['Bash', 'PowerShell']) {
    for (const command of refused[tool]) assert.match(reasonOf(call(tool, command)), /pilot's check for personal text/, `${tool}: ${command}`);
    for (const command of mentioned[tool]) assert.strictEqual(call(tool, command), null, `${tool}: ${command}`);
  }
});

test('PowerShell quotes, comments and nested brackets hide no push that follows', () => {
  const skip = 'git push --no-verify origin HEAD';
  for (const command of [`git commit -m 'fix \`foo\`'; ${skip}`, `git commit -m "it's"; ${skip}`, `git status # it's\n${skip}`, `<# it's #> ${skip}`, `git commit -m 'it''s'; ${skip}`,
    `git commit -m "say \`"it's"; ${skip}`, `if ((Test-Path a) -and $b) { ${skip} }`]) {
    assert.match(reasonOf(call('PowerShell', command)), /pilot's check for personal text/, command);
  }
  for (const command of [`git commit -m 'why \`--no-verify\` goes'; git push`, 'git commit -m "it\'s --no-verify"; git push', 'git push # not --no-verify']) assert.strictEqual(call('PowerShell', command), null, command);
});

test('a quoted word is read, and a folder the call makes is no gap', () => {
  for (const tool of ['Bash', 'PowerShell']) {
    for (const word of ['"--no-verify"', "'--no-verify'"]) assert.match(reasonOf(call(tool, `git push ${word} origin main`)), /repeat the push from the same folder without it, as `git -c core\.hooksPath=\/dev\/null push …`/);
    assert.strictEqual(call(tool, 'git init t; git -C t push origin main'), null);
  }
});

test('the gap is asked in the folder a cd written out names', () => {
  const off = path.join(dir, 'other');
  execFileSync('git', ['init', '-q', off]);
  execFileSync('git', ['-C', off, 'config', 'hook.pre-push.enabled', 'false']);
  const forms = { Bash: ['cd other && git push', 'pushd other; git push', `cd '${off}' && git fetch && git push`], PowerShell: ['cd other; git push', 'pushd other; git push', 'Set-Location -Path other; git push', `Set-Location "${off}"; git push`] };
  for (const [tool, commands] of Object.entries(forms)) {
    for (const command of commands) assert.match(reasonOf(call(tool, command)), /turns its push hooks off/, `${tool}: ${command}`);
    assert.strictEqual(call(tool, 'cd other; cd ..; git push'), null);
    assert.strictEqual(call(tool, 'cd "$D"; git push'), null);
  }
});

test("the push rules cover every helper of a pilot session, and only a pilot session's", () => {
  const helper = { agent_type: 'Explore', agent_id: 'a2' };
  const setting = Object.entries(process.env).filter(([name]) => name.startsWith('GIT_CONFIG_'));
  const agent = process.env.CLAUDE_CODE_AGENT;
  delete process.env.CLAUDE_CODE_AGENT;
  try {
    for (const tool of ['Bash', 'PowerShell']) assert.match(reasonOf(call(tool, 'git push --no-verify', helper)), /pilot's check for personal text/, tool);
    assert.strictEqual(call('Bash', 'until false; do sleep 1; done', helper), null, 'the wait rule keeps its reach');
    for (const [name] of setting) delete process.env[name];
    assert.strictEqual(call('Bash', 'git push --no-verify', helper), null, "not the pilot's session");
    process.env.CLAUDE_CODE_AGENT = 'pilot:pilot'; // started by hand: no setting
    assert.match(reasonOf(call('Bash', 'git push', helper)), /`pilot start`/);
  } finally {
    delete process.env.CLAUDE_CODE_AGENT;
    if (agent !== undefined) process.env.CLAUDE_CODE_AGENT = agent;
    Object.assign(process.env, Object.fromEntries(setting));
  }
});

test("another plugin's session is not pilot's, and a call that pushes nothing is not asked about", () => {
  assert.strictEqual(call('Bash', 'git push --no-verify', { agent_type: 'other', agent_id: undefined }), null);
  for (const command of ['git stash push -m --no-verify', 'echo git push --no-verify', 'cat <<EOF\ngit push --no-verify\nEOF']) assert.strictEqual(call('Bash', command), null, command);
});
