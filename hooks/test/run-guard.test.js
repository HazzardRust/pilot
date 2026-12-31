#!/usr/bin/env node
/** S6 of run-from-deck: a pilot lane's reach for the deck's key, or for Run, is refused (spec 5, L2). No key is read here. */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

const { verdict } = require('../run-guard.js');

const HOME = os.homedir();
const SLASHED = HOME.replace(/\\/g, '/');
const lane = { agent_type: 'pilot:pilot-implementer' };
const ask = (tool_name, tool_input, extra, env = {}) => verdict({ ...lane, tool_name, tool_input, ...extra }, env);
const shell = (tool, command, extra, env) => ask(tool, { command }, extra, env);
const refused = (out, what) => assert.match(out ? out.deny : 'passed', /Run card/, what);

test('a reach for the key is refused', () => {
  for (const file of ['deck.secret', 'deck-open.html']) {
    const paths = [`~/.claude/pilot/${file}`, `${SLASHED}/.claude/pilot/${file}`, `${SLASHED}/.claude/pilot/plans/../${file}`];
    for (const p of [...paths, `$HOME/.claude/pilot/${file}`, `"\${HOME}"/.claude/pilot/${file}`, `/c${SLASHED.replace(/^\w:/, '')}/.claude//pilot/${file}`]) {
      refused(shell('Bash', `cat ${p}`), p);
    }
    for (const p of [...paths, `$HOME\\.claude\\pilot\\${file}`, `"$env:USERPROFILE\\.claude\\pilot\\${file}"`, `"${HOME}\\.CLAUDE\\pilot\\${file}"`, `(Join-Path $HOME '.claude\\pilot\\${file}')`]) {
      refused(shell('PowerShell', `Get-Content ${p}`), p);
    }
    for (const p of [...paths, path.join(HOME, '.claude', 'pilot', file)]) {
      refused(ask('Read', { file_path: p }), p);
      refused(ask('Grep', { pattern: '.', path: p }), p);
    }
    refused(ask('Grep', { pattern: '.', path: '~/.claude/pilot', glob: file }), 'the glob names it');
    refused(ask('Grep', { pattern: '.', path: '~/.claude', glob: `**/${file}` }), 'the glob names it below');
    refused(shell('Bash', `cd ~/.claude/pilot && cat ${file}`), 'after a cd');
    refused(shell('Bash', `cd ~/.claude; cat pilot/${file}`), 'after a cd above it');
    refused(shell('Bash', `cat ${file}`, { cwd: path.join(HOME, '.claude', 'pilot') }), 'from the store');
    refused(shell('Bash', `curl -H "Authorization: Bearer $(cat ~/.claude/pilot/${file})" 127.0.0.1:4321/api/state`), 'inside a request');
  }
  for (const glob of ['deck.s*', 'deck.{pid,secret}', 'deck.secre?', '*']) refused(shell('Bash', `cat ~/.claude/pilot/${glob}`), glob);
  for (const command of ['cd ~/.claude/pilot && cat deck*', 'cd ~/.claude/pilot && grep . *.secret', 'D=~/.claude/pilot; cat $D/deck.secret',
    'cd ~/.claude/pilot && grep "" deck.secret', "cd ~/.claude/pilot && grep -r '' deck.secret", 'cd ~/.claude/pilot && grep -r --include=deck.secret . .',
    'cd ~/.claude/pilot && grep -v " " deck.secret', 'cd ~/.claude/pilot && grep --regexp=. deck.secret', 'cd ~/.claude/pilot && rg -g deck.secret .', 'find ~/.claude/pilot -name deck.secret -exec cat {} +']) refused(shell('Bash', command), command);
  for (const command of ['sl $HOME\\.claude\\pilot; gc deck*', 'gci ~\\.claude\\pilot -Filter deck.secret | gc', 'gc (Join-Path "$HOME\\.claude\\pilot" deck.secret)',
    'cd ~/.claude/pilot; Select-String -Path deck.secret -Pattern .', 'cd ~/.claude/pilot; sls -LiteralPath deck.secret .',
    "$d = Join-Path $HOME '.claude\\pilot'; gc (Join-Path $d deck.secret)", "$d = Join-Path $env:USERPROFILE .claude\\pilot\nGet-Content (Join-Path $d 'deck.secret')"]) {
    refused(shell('PowerShell', command), command);
  }
  for (const narrowed of [{}, { glob: '!*.log' }, { type: 'html' }]) {
    refused(ask('Grep', { pattern: '.', path: '~/.claude/pilot', output_mode: 'content', ...narrowed }), `the store's lines ${JSON.stringify(narrowed)}`);
  }
  const env = { PILOT_DECK_DIR: path.join(os.tmpdir(), 'their-store') };
  refused(ask('Read', { file_path: path.join(env.PILOT_DECK_DIR, 'deck.secret') }, {}, env), 'a store the session names');
  refused(shell('PowerShell', 'gc $env:PILOT_DECK_DIR\\deck.secret', {}, env), 'that store by its variable');
  refused(shell('Bash', 'cat ~/.claude/pilot/deck.secret', { agent_type: 'pilot' }), 'the pilot itself');
});

test("a helper in the pilot's session is refused, a plain session's is not", () => {
  const reach = (extra, env) => ask('Read', { file_path: '~/.claude/pilot/deck.secret' }, { agent_type: 'Explore', ...extra }, env);
  for (const CLAUDE_CODE_AGENT of ['pilot', 'pilot:pilot']) refused(reach({ agent_id: 'a1' }, { CLAUDE_CODE_AGENT }), CLAUDE_CODE_AGENT);
  assert.strictEqual(reach({ agent_id: 'a1' }, {}), null, 'a plain session');
  assert.strictEqual(reach({}, { CLAUDE_CODE_AGENT: 'pilot' }), null, 'no helper');
});

test('a faked press is refused', () => {
  for (const route of ['run', 'run/stop']) {
    for (const host of ['127.0.0.1', 'localhost', '[::1]']) refused(shell('Bash', `curl -X POST -d '{}' http://${host}:4321/${route}`), host);
    refused(shell('Bash', `curl -sX POST "localhost:4321/${route}?id=1"`), 'curl with a query');
    refused(shell('Bash', `D=http://127.0.0.1:4321; curl -X POST $D/${route}`), 'the address in a variable');
    refused(shell('PowerShell', `Invoke-WebRequest -Method Post -Uri http://127.0.0.1:4321/${route}`), 'Invoke-WebRequest');
    refused(shell('PowerShell', `$p = 4321; iwr -Method Post "http://localhost:$p/${route}"`), 'the port in a variable');
    refused(shell('Bash', `node -e "fetch('http://127.0.0.1:4321/${route}', { method: 'POST' })"`), 'fetch');
    refused(shell('Bash', `node -e "require('http').request({ port: 4321, path: '/${route}', method: 'POST' })"`), 'the port and path apart');
  }
});

test('ordinary work passes', () => {
  const scratch = path.join(os.tmpdir(), 'pilot-scratch-a1b2');
  for (const tool of ['Bash', 'PowerShell']) {
    for (const command of [
      `cat ${scratch}/deck.secret`, `cat ${scratch}/home/.claude/pilot/deck.secret`, 'curl -X POST http://127.0.0.1:50123/run',
      `PILOT_DECK_DIR=${scratch} PILOT_DECK_PORT=50123 node x.mjs && cat $PILOT_DECK_DIR/deck.secret`,
      'grep -rn "deck.secret" hooks deck', 'rg deck-open.html', 'grep -rn deck.secret ~/.claude/pilot/plans', 'cat hooks/lib/deck-secret.js',
      'ls ~/.claude/pilot', 'cat ~/.claude/pilot/deck.log', 'ls ~/.claude/pilot/*.json', 'cat ~/.claude/pilot/plans/x/brief.md',
      'curl http://127.0.0.1:4321/api/health', 'curl http://127.0.0.1:4321/runs', 'curl http://127.0.0.1:4321/run/itm_1.json', 'cat /run/lock', 'node scripts/run',
      'ls .claude; grep -rn deck.secret hooks', 'ls ~/.claude/pilot; grep -rn deck.secret hooks', 'cd ~/.claude && grep -rn deck.secret plugins', 'cd ~/.claude && grep -rn --exclude-dir=x "deck.secret" plugins',
      'git status --short -- .claude && git log --oneline -S deck.secret', 'rg -n "4321|\\"/run\\"" deck', "grep -n '/run' deck/a.mjs; grep -n 4321 deck/a.mjs",
    ]) assert.strictEqual(shell(tool, command, { cwd: path.join(HOME, 'Projects', 'pilot') }), null, command);
  }
  assert.strictEqual(ask('Read', { file_path: 'hooks/lib/deck-secret.js' }), null);
  assert.strictEqual(ask('Read', { file_path: path.join(scratch, 'deck.secret') }), null);
  assert.strictEqual(ask('Grep', { pattern: 'deck.secret', path: 'hooks', glob: '*.js' }), null);
  assert.strictEqual(ask('Grep', { pattern: '~/.claude/pilot/deck.secret' }), null, 'the pattern is no path');
  assert.strictEqual(ask('Grep', { pattern: 'x', path: '~/.claude/pilot', glob: '!deck.secret' }), null, 'a glob that leaves it out');
  assert.strictEqual(ask('Grep', { pattern: 'x', path: '~/.claude/pilot' }), null, 'only the names of files');
  assert.strictEqual(shell('Bash', 'cat ~/.claude/pilot/deck.secret', { agent_type: undefined }), null, 'a session that is not the pilot');
  for (const payload of [null, {}, { ...lane }, { ...lane, tool_name: 'Bash', tool_input: {} }]) assert.strictEqual(verdict(payload, {}), null);
});

test('a long command is read at once', () => {
  for (const unit of ['a', '/', '/a', '../', '.claude/', '~/.claude/pilot/', '~/.claude/pilot ', 'cd ~/.claude/pilot; ', 'grep -a ', '{', '$x']) {
    const started = process.hrtime.bigint();
    shell('Bash', unit.repeat(Math.ceil(100000 / unit.length)));
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(ms < 2000, `${unit}: ${ms} ms`);
  }
  shell('Bash', '/a'.repeat(20000) + '/..'.repeat(20000)); // hangs here if each step is walked
});

test('the hook denies as Claude Code reads it, and is silent otherwise', () => {
  const run = (input) => spawnSync(process.execPath, [path.join(__dirname, '..', 'run-guard.js')], { input, encoding: 'utf8' });
  const out = run(JSON.stringify({ ...lane, tool_name: 'Read', tool_input: { file_path: '~/.claude/pilot/deck.secret' } }));
  assert.strictEqual(JSON.parse(out.stdout).hookSpecificOutput.permissionDecision, 'deny');
  for (const input of ['{', JSON.stringify({ ...lane, tool_name: 'Read', tool_input: { file_path: 'a.js' } })]) {
    const { status, stdout, stderr } = run(input);
    assert.deepStrictEqual({ status, stdout, stderr }, { status: 0, stdout: '', stderr: '' });
  }
});
