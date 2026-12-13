/** leaner-runs S1: `pilot plugins` reports what loads here and why (spec 1, 2; A8, A10). Scratch home and repo only. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { hasDeclaration, main, pluginReport, proposal } from '../plugins.mjs';

const aTemp = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const putJson = (file, value) => put(file, JSON.stringify(value, null, 2));

/** Installs a plugin under the scratch home's cache with `skills` skill folders and `servers` MCP servers. */
const install = (home, id, { skills = 0, servers = 0 } = {}) => {
  const [name, market] = id.split('@');
  const root = path.join(home, '.claude', 'plugins', 'cache', market, name, '1.0.0');
  for (let i = 0; i < skills; i += 1) put(path.join(root, 'skills', `s${i}`, 'SKILL.md'), `# s${i}\n`);
  if (servers > 0) {
    const mcpServers = {};
    for (let i = 0; i < servers; i += 1) mcpServers[`srv${i}`] = { command: 'node', args: [`s${i}.js`] };
    putJson(path.join(root, '.mcp.json'), { mcpServers });
  }
  return root;
};

const writeInstalled = (home, roots) => {
  const plugins = {};
  for (const [id, root] of Object.entries(roots)) plugins[id] = [{ scope: 'user', installPath: root, version: '1.0.0' }];
  putJson(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), { version: 2, plugins });
};

const userSettings = (home, enabledPlugins) => putJson(path.join(home, '.claude', 'settings.json'), { enabledPlugins });
const projectSettings = (repo, enabledPlugins) => putJson(path.join(repo, '.claude', 'settings.json'), { enabledPlugins });
const localSettings = (repo, enabledPlugins) => putJson(path.join(repo, '.claude', 'settings.local.json'), { enabledPlugins });

const synced = (home, name, { skills = 0 } = {}) => {
  const dir = path.join(home, '.claude', 'plugins', 'synced', 'acct_org', name);
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < skills; i += 1) put(path.join(dir, 'skills', `k${i}`, 'SKILL.md'), `# k${i}\n`);
  putJson(`${dir}.meta.json`, { marketplace_kind: 'account_uploads' });
};

const byId = (rows) => Object.fromEntries(rows.map((row) => [row.id, row]));

test('every loading plugin has a row: 2 user, 1 project, 1 local and 1 synced plugin give 5 rows with their scopes, sources and the higher scope value', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  writeInstalled(home, {
    'alpha@market': install(home, 'alpha@market'),
    'beta@market': install(home, 'beta@market'),
    'gamma@market': install(home, 'gamma@market'),
    'delta@market': install(home, 'delta@market'),
  });
  userSettings(home, { 'alpha@market': true, 'beta@market': true });
  projectSettings(repo, { 'gamma@market': true });
  localSettings(repo, { 'delta@market': true, 'beta@market': false });
  synced(home, 'teach-me~g2');

  const rows = pluginReport({ home, repo });
  const got = byId(rows);

  assert.equal(rows.length, 5);
  assert.deepEqual(Object.keys(got).sort(), ['alpha@market', 'beta@market', 'delta@market', 'gamma@market', 'teach-me@synced']);
  assert.deepEqual(got['alpha@market'].scopes, ['user']);
  assert.deepEqual(got['gamma@market'].scopes, ['project']);
  assert.deepEqual(got['delta@market'].scopes, ['local']);
  assert.deepEqual(got['beta@market'].scopes, ['user', 'local']);
  assert.equal(got['beta@market'].value, false, 'local scope false wins over user true');
  assert.equal(got['alpha@market'].value, true);
  for (const id of ['alpha@market', 'beta@market', 'gamma@market', 'delta@market']) assert.equal(got[id].source, 'settings');
  assert.equal(got['teach-me@synced'].source, 'synced');
  assert.deepEqual(got['teach-me@synced'].scopes, []);
  for (const row of rows) assert.equal('tokens' in row, false, 'no probe recorded tokens here');
});

test('a higher scope false wins both ways: project true over user false, local false over project true', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  userSettings(home, { 'one@m': false, 'two@m': true });
  projectSettings(repo, { 'one@m': true, 'two@m': true });
  localSettings(repo, { 'two@m': false });

  const got = byId(pluginReport({ home, repo }));

  assert.equal(got['one@m'].value, true);
  assert.equal(got['two@m'].value, false);
  assert.deepEqual(got['two@m'].scopes, ['user', 'project', 'local']);
});

test('counts come from the installed files: 3 skills/*/SKILL.md and a 2-server .mcp.json give skills 3 and mcpServers 2', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  const root = install(home, 'counted@market', { skills: 3, servers: 2 });
  // A skills folder without SKILL.md is not a skill.
  fs.mkdirSync(path.join(root, 'skills', 'empty'), { recursive: true });
  const meter = install(home, 'meter@market');
  put(path.join(meter, 'commands', 'usage.md'), '# usage\n');
  put(path.join(meter, 'commands', 'themes.md'), '# themes\n');
  put(path.join(meter, 'commands', 'notes.txt'), 'not a command\n');
  writeInstalled(home, { 'counted@market': root, 'meter@market': meter });
  userSettings(home, { 'counted@market': true, 'meter@market': true });
  synced(home, 'mcpmarket-me', { skills: 2 });

  const got = byId(pluginReport({ home, repo }));

  assert.equal(got['counted@market'].skills, 3);
  assert.equal(got['meter@market'].skills, 2, 'commands/*.md list as skills');
  assert.equal(got['counted@market'].mcpServers, 2);
  assert.equal(got['mcpmarket-me@synced'].skills, 2);
  assert.equal(got['mcpmarket-me@synced'].mcpServers, 0);
});

test('a plugin enabled but not installed, or installed outside the plugin cache, counts 0 and keeps its row', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  const outside = aTemp(t, 'pilot-plugins-outside-');
  put(path.join(outside, 'skills', 'x', 'SKILL.md'), '# x\n');
  writeInstalled(home, { 'stray@market': outside });
  userSettings(home, { 'stray@market': true, 'ghost@market': true });

  const got = byId(pluginReport({ home, repo }));

  assert.equal(got['stray@market'].skills, 0, 'an installPath outside ~/.claude/plugins is not read');
  assert.equal(got['ghost@market'].skills, 0);
  assert.equal(got['ghost@market'].mcpServers, 0);
});

test('built-ins and claude.ai connectors are rows with their own source (A8)', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  putJson(path.join(home, '.claude', 'plugins', 'store', 'cc-plugin-agents-md_builtin-b049b47b3618.json'), {});
  putJson(path.join(home, '.claude.json'), {
    pluginUsage: { 'cc-plugin-diff@builtin': {}, 'cc-plugin-agents-md@builtin': {}, 'teach-me@inline': {} },
    claudeAiMcpEverConnected: ['claude.ai Gmail', 'claude.ai Google Drive', 42],
    oauthAccount: { emailAddress: 'secret@example.com' },
  });

  const rows = pluginReport({ home, repo });
  const got = byId(rows);

  assert.equal(got['cc-plugin-agents-md@builtin'].source, 'built-in');
  assert.equal(got['cc-plugin-diff@builtin'].source, 'built-in');
  assert.equal(got['claude.ai Gmail'].source, 'claude.ai account');
  assert.equal(got['claude.ai Gmail'].mcpServers, 1);
  assert.equal(got['claude.ai Google Drive'].source, 'claude.ai account');
  assert.equal(rows.length, 4, 'one built-in row per id, no inline usage row, no non-string connector');
  assert.equal(JSON.stringify(rows).includes('secret@example.com'), false);
});

/** Every file under `dirs`, with its bytes and mtime. */
const snapshot = (dirs) => {
  const seen = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else seen[full] = { bytes: fs.readFileSync(full).toString('base64'), mtime: fs.statSync(full).mtimeMs };
    }
  };
  for (const dir of dirs) walk(dir);
  return seen;
};

test('it writes nothing: every file under the scratch home and repo has the same bytes and mtime after pilot plugins and pilot plugins --json', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  fs.mkdirSync(path.join(repo, '.git'));
  writeInstalled(home, { 'alpha@market': install(home, 'alpha@market', { skills: 1, servers: 1 }) });
  userSettings(home, { 'alpha@market': true });
  projectSettings(repo, { 'gamma@market': true });
  localSettings(repo, { 'alpha@market': false });
  synced(home, 'teach-me', { skills: 1 });
  putJson(path.join(home, '.claude.json'), { claudeAiMcpEverConnected: ['claude.ai Gmail'] });
  const sub = path.join(repo, 'sub');
  fs.mkdirSync(sub);
  const before = snapshot([home, repo]);

  let out = '';
  const io = { out: (s) => (out += s), err: () => {}, home, cwd: sub };
  assert.equal(main([], io), 0);
  assert.equal(main(['--json'], io), 0);

  assert.deepEqual(snapshot([home, repo]), before);
  assert.match(out, /alpha@market/);
  assert.match(out, /gamma@market/, 'a subdirectory reads its repository root settings');
});

test('pilot plugins --json prints the rows; an unknown argument is a usage error, exit 2', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  userSettings(home, { 'alpha@market': true });

  let out = '';
  let err = '';
  const io = { out: (s) => (out += s), err: (s) => (err += s), home, cwd: repo };
  assert.equal(main(['--json'], io), 0);
  assert.deepEqual(JSON.parse(out), [{ id: 'alpha@market', scopes: ['user'], value: true, source: 'settings', skills: 0, mcpServers: 0, used: 0, everywhere: 0, elsewhere: [], planned: null }]);

  out = '';
  assert.equal(main(['--bogus'], io), 2);
  assert.equal(out, '');
  assert.match(err, /usage: pilot plugins/);
});

test('bad files read as empty: malformed settings and installed_plugins.json, keys __proto__ and a/b@c, give no throw and none of them a row', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  put(path.join(home, '.claude', 'settings.json'), '{ not json');
  put(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), '[[[');
  put(path.join(home, '.claude.json'), 'null');
  put(path.join(repo, '.claude', 'settings.json'), '{"enabledPlugins": {"__proto__": true, "a/b@c": true, "ok@m": "yes", "fine@m": true}}');
  put(path.join(repo, '.claude', 'settings.local.json'), '{"enabledPlugins": ["x@y"]}');
  // A synced folder whose name is not a plugin name is not a row.
  synced(home, '..evil name');

  let rows;
  assert.doesNotThrow(() => (rows = pluginReport({ home, repo })));

  assert.deepEqual(rows.map((row) => row.id), ['fine@m'], 'only the well-formed boolean entry is a row');
});

test('a repository project install beats the user install; a bare .mcp.json and manifest servers count once each', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  const userRoot = install(home, 'dual@market', { skills: 1 });
  const projectRoot = path.join(home, '.claude', 'plugins', 'cache', 'market', 'dual', '2.0.0');
  for (const s of ['a', 'b']) put(path.join(projectRoot, 'skills', s, 'SKILL.md'), `# ${s}\n`);
  putJson(path.join(projectRoot, '.mcp.json'), { one: { command: 'x' }, two: { command: 'y' } });
  putJson(path.join(projectRoot, '.claude-plugin', 'plugin.json'), { name: 'dual', mcpServers: { two: {}, three: {} } });
  putJson(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), {
    plugins: {
      'dual@market': [
        { scope: 'user', installPath: userRoot },
        { scope: 'project', installPath: projectRoot, projectPath: repo },
      ],
    },
  });
  projectSettings(repo, { 'dual@market': true });

  const got = byId(pluginReport({ home, repo }));

  assert.equal(got['dual@market'].skills, 2);
  assert.equal(got['dual@market'].mcpServers, 3, 'one, two, three');
});

test('run in the home folder, its settings are the user scope only', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  userSettings(home, { 'alpha@market': true });

  assert.deepEqual(pluginReport({ home, repo: home }).map((row) => row.scopes), [['user']]);
});

test('a linked skill folder counts; an install folder linked to outside the plugin root is not read', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  const elsewhere = aTemp(t, 'pilot-plugins-elsewhere-');
  put(path.join(elsewhere, 'skills', 'far', 'SKILL.md'), '# far\n');
  put(path.join(elsewhere, 'linked', 'SKILL.md'), '# linked\n');
  const root = install(home, 'linky@market', { skills: 1 });
  fs.symlinkSync(path.join(elsewhere, 'linked'), path.join(root, 'skills', 'linked'), 'junction');
  const escape = path.join(home, '.claude', 'plugins', 'cache', 'market', 'escape');
  fs.symlinkSync(elsewhere, escape, 'junction');
  writeInstalled(home, { 'linky@market': root, 'escape@market': escape });
  userSettings(home, { 'linky@market': true, 'escape@market': true });

  const got = byId(pluginReport({ home, repo }));

  assert.equal(got['linky@market'].skills, 2);
  assert.equal(got['escape@market'].skills, 0);
});

test('bad installed entries read as empty: a non-array entry, a missing installPath and a __proto__ key give counts 0', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  put(
    path.join(home, '.claude', 'plugins', 'installed_plugins.json'),
    '{"plugins": {"__proto__": [{"installPath": "x"}], "a@m": {"installPath": 1}, "b@m": [{"scope": "user"}], "c@m": [null]}}',
  );
  userSettings(home, { 'a@m': true, 'b@m': true, 'c@m': true });

  const rows = pluginReport({ home, repo });

  assert.deepEqual(rows.map((row) => [row.id, row.skills, row.mcpServers]), [['a@m', 0, 0], ['b@m', 0, 0], ['c@m', 0, 0]]);
});

/* leaner-runs S3: the plugin proposal (spec 4, 5; A9, A12). Transcript lines follow plugins-evidence.test.mjs. */

const slug = (dir) => path.resolve(dir).replace(/[^A-Za-z0-9]/g, '-');
/** One recent MCP call by `plugin` in the project folder `key`, the line shape Claude Code writes. */
const usedIn = (home, key, plugin) => {
  const file = path.join(home, '.claude', 'projects', key, 'session.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(
    file,
    `${JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: `mcp__plugin_${plugin}_${plugin}__go`, input: {} }] } })}\n`,
  );
};

test('unused user plugins become drops at user scope with cost and file; a plugin used only here is an add at project naming the repository settings', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  writeInstalled(home, { 'idle@m': install(home, 'idle@m', { skills: 3, servers: 1 }), 'spare@m': install(home, 'spare@m', { skills: 2 }), 'busy@m': install(home, 'busy@m') });
  userSettings(home, { 'idle@m': true, 'spare@m': true, 'busy@m': true });
  usedIn(home, slug(repo), 'busy');

  const { adds, drops } = proposal(pluginReport({ home, repo }), { home, repo });
  const userFile = path.join(home, '.claude', 'settings.json');

  assert.deepEqual(drops.map((d) => [d.id, d.scope, d.file]).sort(), [['busy@m', 'user', userFile], ['idle@m', 'user', userFile], ['spare@m', 'user', userFile]]);
  const idle = drops.find((d) => d.id === 'idle@m');
  assert.equal(idle.cost, '3 skills, 1 MCP');
  assert.deepEqual(idle.argv, ['claude', 'plugin', 'disable', 'idle@m', '--scope', 'user']);
  assert.deepEqual(adds, [{ id: 'busy@m', scope: 'project', why: '1 calls here', cost: '0 skills, 0 MCP', file: path.join(repo, '.claude', 'settings.json'), argv: ['claude', 'plugin', 'enable', 'busy@m', '--scope', 'project'] }]);
});

test('the personal set follows common use: used in 2 projects stays with no line; used in 1 other project is a user drop naming it', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  userSettings(home, { 'common@m': true, 'theirs@m': true });
  usedIn(home, 'C--work-alpha', 'common');
  usedIn(home, 'C--work-beta', 'common');
  usedIn(home, 'C--work-gamma', 'theirs');

  const report = pluginReport({ home, repo });
  const { adds, drops } = proposal(report, { home, repo });

  assert.equal(report.find((r) => r.id === 'common@m').everywhere, 2);
  assert.deepEqual(adds, []);
  const userDrops = drops.filter((d) => d.scope === 'user');
  assert.deepEqual(userDrops.map((d) => d.id), ['theirs@m'], 'no user line for the plugin used in 2 projects');
  assert.match(userDrops[0].why, /C--work-gamma/);
});

test('a plugin kept at user scope that this repository neither uses nor plans is a project drop; used here, it has no line', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  userSettings(home, { 'common@m': true, 'mine@m': true });
  for (const key of ['C--work-alpha', 'C--work-beta']) {
    usedIn(home, key, 'common');
    usedIn(home, key, 'mine');
  }
  usedIn(home, slug(repo), 'mine');

  const { adds, drops } = proposal(pluginReport({ home, repo }), { home, repo });

  assert.deepEqual(adds, []);
  assert.deepEqual(drops.map((d) => [d.id, d.scope, d.file, d.argv.join(' ')]), [['common@m', 'project', path.join(repo, '.claude', 'settings.json'), 'claude plugin disable common@m --scope project']]);
});

test('run in the home folder, the proposal has no project or local line, since there they would write the user file', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  userSettings(home, { 'common@m': true, 'busy@m': true });
  for (const key of ['C--work-alpha', 'C--work-beta']) usedIn(home, key, 'common');
  usedIn(home, slug(home), 'busy');

  const { adds, drops } = proposal(pluginReport({ home, repo: home }), { home, repo: home });

  assert.deepEqual([...adds, ...drops].filter((l) => l.scope !== 'user'), []);
  assert.deepEqual(drops.map((d) => d.id), [], 'a used plugin gets no user drop when its project add cannot be written');
});

test('a repository whose .claude folder links elsewhere gets no project or local line: Claude Code would write through the link', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  userSettings(home, { 'common@m': true, 'busy@m': true });
  for (const key of ['C--work-alpha', 'C--work-beta']) usedIn(home, key, 'common');
  usedIn(home, slug(repo), 'busy');
  fs.symlinkSync(path.join(home, '.claude'), path.join(repo, '.claude'), 'junction');

  const { adds, drops } = proposal(pluginReport({ home, repo }), { home, repo });

  assert.deepEqual([...adds, ...drops], []);
});

test('argv is safe: every element is a fixed word or a <name>@<market> id, and a malformed id gets no line', () => {
  const row = (id, extra = {}) => ({ id, scopes: ['user'], value: true, source: 'settings', skills: 0, mcpServers: 0, used: 0, everywhere: 0, planned: null, elsewhere: [], ...extra });
  const rows = [row('ok@m'), row('a b@m'), row('x;rm -rf@m'), row('--help@m'), row('used@m', { used: 4 }), row('loc@m', { scopes: ['local'] }), row('plan', { source: 'not loaded', value: false, planned: 'package.json' })];

  const { adds, drops } = proposal(rows, { home: 'H', repo: 'R' });
  const fixed = new Set(['claude', 'plugin', 'enable', 'disable', '--scope', 'project', 'local', 'user']);
  const lines = [...adds, ...drops];

  assert.ok(lines.length >= 4);
  for (const line of lines) for (const word of line.argv) assert.ok(fixed.has(word) || /^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$/.test(word), word);
  assert.deepEqual(lines.map((l) => l.id).sort(), ['loc@m', 'ok@m', 'used@m', 'used@m']);
  assert.equal(drops.find((d) => d.id === 'loc@m').file, path.join('R', '.claude', 'settings.local.json'));
});

test('once per repository: an enabledPlugins key in the committed settings, even {}, is a declaration; absent key, missing file or a local-only list is not', (t) => {
  const repo = aTemp(t, 'pilot-plugins-repo-');
  assert.equal(hasDeclaration({ repo }), false, 'no file');
  localSettings(repo, { 'a@m': true });
  assert.equal(hasDeclaration({ repo }), false, 'local-only list');
  putJson(path.join(repo, '.claude', 'settings.json'), { permissions: {} });
  assert.equal(hasDeclaration({ repo }), false, 'key absent');
  for (const enabledPlugins of [null, [], 'x@m']) {
    putJson(path.join(repo, '.claude', 'settings.json'), { enabledPlugins });
    assert.equal(hasDeclaration({ repo }), false, `enabledPlugins ${JSON.stringify(enabledPlugins)}`);
  }
  put(path.join(repo, '.claude', 'settings.json'), '{ "enabledPlugins": {');
  assert.equal(hasDeclaration({ repo }), false, 'a file that does not parse');
  projectSettings(repo, {});
  assert.equal(hasDeclaration({ repo }), true, 'empty committed list');
});

test('planned, switched off and project-declared rows: a plan alone moves a plugin to project, an off plugin has no drop, an unused project declaration is a project drop', () => {
  const row = (id, extra) => ({ id, scopes: ['user'], value: true, source: 'settings', skills: 1, mcpServers: 0, used: 0, everywhere: 0, planned: null, elsewhere: [], ...extra });
  const rows = [row('plan@m', { planned: 'dependency @supabase/supabase-js' }), row('off@m', { value: false }), row('proj@m', { scopes: ['project'] })];

  const { adds, drops } = proposal(rows, { home: 'H', repo: 'R' });

  assert.deepEqual(adds.map((l) => [l.id, l.scope]), [['plan@m', 'project']]);
  assert.deepEqual(drops.map((l) => [l.id, l.scope]), [['plan@m', 'user'], ['proj@m', 'project']]);
});

test('pilot plugins --declared exits 0 with a committed list and 1 without; --proposal --json prints adds and drops', (t) => {
  const home = aTemp(t, 'pilot-plugins-home-');
  const repo = aTemp(t, 'pilot-plugins-repo-');
  fs.mkdirSync(path.join(repo, '.git'));
  userSettings(home, { 'idle@m': true });
  let out = '';
  const io = { out: (s) => (out += s), err: () => {}, home, cwd: repo };

  assert.equal(main(['--declared'], io), 1);
  assert.equal(main(['--proposal', '--json'], io), 0);
  assert.deepEqual(JSON.parse(out).drops.map((d) => d.id), ['idle@m']);
  projectSettings(repo, {});
  assert.equal(main(['--declared'], io), 0);
});
