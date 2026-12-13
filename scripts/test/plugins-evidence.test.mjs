/**
 * leaner-runs S2: each plugin shows its evidence here (spec 3; A11). Scratch home and repo only; no spawn.
 * Transcript lines follow the shape Claude Code writes (an `assistant` line, `message.content[]` blocks of
 * `type: 'tool_use'` with `name` and `input`, an ISO `timestamp`), its keys read off a real transcript.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { evidence, plannedHere } from '../plugins-evidence.mjs';
import { main } from '../plugins.mjs';

const SECRET = 'sk-live-SECRET';
const RECENT = '2026-11-30T12:00:00.000Z';
const OLD = '2026-01-01T00:00:00.000Z';
const SINCE = Date.parse('2026-11-01T00:00:00.000Z');

const aTemp = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const slug = (dir) => path.resolve(dir).replace(/[^A-Za-z0-9]/g, '-');

const toolUse = (name, input = {}, timestamp = RECENT) => ({
  type: 'assistant',
  timestamp,
  sessionId: 's1',
  message: { role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${name.length}`, name, input }] },
});
const said = (text, timestamp = RECENT) => ({ type: 'user', timestamp, message: { role: 'user', content: [{ type: 'text', text }] } });
const mcp = (plugin, timestamp) => toolUse(`mcp__plugin_${plugin}_${plugin}__do_it`, { query: 'x' }, timestamp);
const skill = (id, timestamp) => toolUse('Skill', { skill: id }, timestamp);

/** Writes one transcript under `~/.claude/projects/<key>/`. */
const transcript = (home, key, lines, file = 'session.jsonl') =>
  put(path.join(home, '.claude', 'projects', key, file), lines.map((line) => JSON.stringify(line)).join('\n') + '\n');

const plain = (map) => Object.fromEntries([...map].sort());

test('use is counted from tool and skill names: 3 vercel MCP calls and 1 supabase skill', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  transcript(home, slug(repo), [mcp('vercel'), mcp('vercel'), said('hello'), mcp('vercel'), skill('supabase:setup'), toolUse('Read', { file_path: 'a' })]);

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { supabase: 1, vercel: 3 });
});

test('a subagent transcript of a session counts too', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  transcript(home, slug(repo), [skill('pilot:tdd-workflow')], path.join('sess', 'subagents', 'agent-1.jsonl'));

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { pilot: 1 });
});

test('no transcript text leaves: a secret in message text, tool input or a tool name is in 0 bytes of the output', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  const now = new Date().toISOString();
  put(path.join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'vercel@market': true } }));
  transcript(home, slug(repo), [
    said(`my key is ${SECRET}`, now),
    toolUse(`mcp__plugin_${SECRET}_x__y`, { token: SECRET }, now),
    toolUse('Skill', { skill: `${SECRET}:leak`, args: SECRET }, now),
    toolUse(`mcp__plugin_vercel_vercel__deploy`, { env: SECRET }, now),
  ]);

  for (const argv of [[], ['--json']]) {
    let out = '';
    let err = '';
    assert.equal(main(argv, { out: (s) => (out += s), err: (s) => (err += s), home, cwd: repo }), 0);
    assert.equal(out.includes(SECRET) || err.includes(SECRET), false, `secret leaked by ${argv.join(' ') || 'the table'}`);
    assert.ok(out.length > 0);
  }
  let json = '';
  main(['--json'], { out: (s) => (json += s), err: () => {}, home, cwd: repo });
  assert.equal(JSON.parse(json).find((row) => row.id === 'vercel@market').used, 1, 'the vercel call still counts');
});

test('a call on a line longer than the read chunk still counts once', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  const pad = 'x'.repeat(2.5 * 1024 * 1024);
  transcript(home, slug(repo), [said(pad), toolUse('mcp__plugin_vercel_vercel__deploy', { note: pad }), skill('supabase:setup')]);

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { supabase: 1, vercel: 1 });
});

test('a call line straddling the read chunk boundary counts, and so does the line after it', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  const boundary = 1024 * 1024;
  const emptyPad = JSON.stringify(said('')).length + 1;
  const first = said('y'.repeat(boundary - 20 - emptyPad));
  assert.equal(JSON.stringify(first).length + 1, boundary - 20, 'the second line starts 20 bytes before the boundary');
  transcript(home, slug(repo), [first, mcp('vercel'), skill('supabase:setup')]);

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { supabase: 1, vercel: 1 });
});

test('a last line with no newline still counts', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  put(path.join(home, '.claude', 'projects', slug(repo), 's.jsonl'), `${JSON.stringify(mcp('vercel'))}\n${JSON.stringify(skill('supabase:setup'))}`);

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { supabase: 1, vercel: 1 });
});

test('a line over 16 MB is skipped unparsed and the next line counts; an over-long last line is dropped', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  const huge = JSON.stringify(toolUse('mcp__plugin_stripe_stripe__x', { pad: 'z'.repeat(17 * 1024 * 1024) }));
  put(path.join(home, '.claude', 'projects', slug(repo), 's.jsonl'), `${huge}\n${JSON.stringify(mcp('vercel'))}\n${huge}`);

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { vercel: 1 });
});

test('only this repository counts: <repo>-feat-x is read, a sibling <other>-feat-x is not', (t) => {
  const home = aTemp(t, 'pe-home-');
  const parent = aTemp(t, 'pe-parent-');
  const repo = path.join(parent, 'app');
  fs.mkdirSync(repo);
  transcript(home, slug(repo), [mcp('vercel')]);
  transcript(home, `${slug(repo)}-feat-x`, [mcp('vercel'), skill('stripe:checkout')]);
  transcript(home, `${slug(path.join(parent, 'other'))}-feat-x`, [mcp('vercel'), mcp('supabase')]);
  transcript(home, `${slug(repo)}x`, [mcp('supabase')]);

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { stripe: 1, vercel: 2 });
});

test('old use is ignored: a call older than since counts 0', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  transcript(home, slug(repo), [mcp('vercel', OLD), skill('supabase:setup', OLD), mcp('stripe', RECENT), { ...mcp('vercel'), timestamp: 'never' }]);

  const used = evidence({ home, repo, since: SINCE }).used;
  assert.equal(used.get('vercel') ?? 0, 0);
  assert.equal(used.get('supabase') ?? 0, 0);
  assert.equal(used.get('stripe'), 1);
});

test('unreadable and malformed transcripts read as no use; a folder named like a transcript is skipped', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  const dir = path.join(home, '.claude', 'projects', slug(repo));
  put(path.join(dir, 'bad.jsonl'), 'not json\n\u0000\u0001\n{"type":"assistant","message":null}\n');
  fs.mkdirSync(path.join(dir, 'folder.jsonl'));
  transcript(home, slug(repo), [mcp('vercel')], 'good.jsonl');

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { vercel: 1 });
  assert.deepEqual(plain(evidence({ home: aTemp(t, 'pe-empty-'), repo, since: SINCE }).used), {});
});

test('a transcript linked from outside the project folder is not read', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  const outside = path.join(aTemp(t, 'pe-out-'), 'elsewhere.jsonl');
  put(outside, `${JSON.stringify(mcp('vercel'))}\n`);
  transcript(home, slug(repo), [skill('supabase:setup')]);
  try {
    fs.symlinkSync(outside, path.join(home, '.claude', 'projects', slug(repo), 'linked.jsonl'), 'file');
  } catch {
    t.skip('symbolic links need a privilege this machine lacks');
    return;
  }

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { supabase: 1 });
});

test('common use counts projects: vercel used in 2 of 3 project folders, 5 calls in one, is 2', (t) => {
  const home = aTemp(t, 'pe-home-');
  transcript(home, 'C--a', [mcp('vercel'), mcp('vercel'), mcp('vercel'), mcp('vercel'), mcp('vercel')]);
  transcript(home, 'C--b', [mcp('vercel'), said(SECRET)]);
  transcript(home, 'C--c', [skill('supabase:setup')]);

  const everywhere = evidence({ home, repo: aTemp(t, 'pe-repo-'), since: SINCE }).everywhere;
  assert.deepEqual(plain(everywhere), { supabase: 1, vercel: 2 });
  assert.equal(JSON.stringify(plain(everywhere)).includes(SECRET), false);
});

test('run from a linked worktree, the main checkout is here: its use counts, and checkout and worktree are one project', (t) => {
  const home = aTemp(t, 'pe-home-');
  const parent = aTemp(t, 'pe-parent-');
  const repo = path.join(parent, 'app');
  const worktree = path.join(parent, 'far', 'wt');
  // The layout `git worktree add` writes: a `.git` file naming the admin folder, whose `commondir` leads back.
  put(path.join(repo, '.git', 'worktrees', 'wt', 'commondir'), '../..\n');
  put(path.join(worktree, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'wt')}\n`);
  transcript(home, slug(repo), [mcp('vercel'), mcp('supabase')]);
  transcript(home, slug(worktree), [mcp('stripe'), mcp('supabase')]);
  transcript(home, 'C--other', [mcp('supabase')]);

  const { used, everywhere, elsewhere } = evidence({ home, repo: worktree, since: SINCE });
  assert.deepEqual(plain(used), { stripe: 1, supabase: 2, vercel: 1 });
  assert.deepEqual(plain(everywhere), { stripe: 1, supabase: 2, vercel: 1 });
  assert.deepEqual(plain(elsewhere), { supabase: ['C--other'] });
});

test('a planted .git file whose commondir names another .git outside git\'s layout makes nothing else here', (t) => {
  const home = aTemp(t, 'pe-home-');
  const parent = aTemp(t, 'pe-parent-');
  const victim = path.join(parent, 'victim');
  const repo = path.join(parent, 'cloned');
  fs.mkdirSync(path.join(victim, '.git'), { recursive: true });
  put(path.join(repo, 'fake', 'commondir'), `${path.join(victim, '.git')}\n`);
  put(path.join(repo, '.git'), 'gitdir: fake\n');
  transcript(home, slug(victim), [mcp('vercel')]);

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), {});
});

test('the project folder matches in any case, as Claude Code keys it', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  transcript(home, slug(repo).toLowerCase(), [mcp('vercel')]);
  transcript(home, `${slug(repo).toUpperCase()}-FEAT`, [mcp('stripe')]);

  assert.deepEqual(plain(evidence({ home, repo, since: SINCE }).used), { stripe: 1, vercel: 1 });
});

test('planned work counts: a supabase dependency is named; stripe-ansi alone is no stripe', (t) => {
  const repo = aTemp(t, 'pe-repo-');
  put(path.join(repo, 'package.json'), JSON.stringify({ dependencies: { '@supabase/supabase-js': '^2.0.0', 'stripe-ansi': '^1.0.0' } }));

  const planned = plannedHere({ repo, texts: [] });
  assert.equal(planned.get('supabase'), 'dependency @supabase/supabase-js');
  assert.equal(planned.has('stripe'), false);
});

test('planned work counts: a root vercel.json, and a ticket naming stripe', (t) => {
  const repo = aTemp(t, 'pe-repo-');
  put(path.join(repo, 'vercel.json'), '{}');

  const planned = plannedHere({ repo, texts: [{ id: 'itm_abc123', text: 'Take card payments with Stripe Checkout.' }, { id: 'itm_x', text: 'colour with stripe-ansi' }] });
  assert.deepEqual(plain(planned), { stripe: 'ticket itm_abc123', vercel: 'root vercel.json' });
  assert.deepEqual(plain(plannedHere({ repo: aTemp(t, 'pe-none-'), texts: [] })), {});
});

test('a plugin planned work needs but nothing loads is a row of its own, off, with why', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  put(path.join(repo, 'package.json'), JSON.stringify({ dependencies: { '@supabase/postgrest-js': '^1.0.0' } }));

  let out = '';
  main(['--json'], { out: (s) => (out += s), err: () => {}, home, cwd: repo });
  assert.deepEqual(JSON.parse(out), [
    { id: 'supabase', scopes: [], value: false, source: 'not loaded', skills: 0, mcpServers: 0, used: 0, everywhere: 0, elsewhere: [], planned: 'dependency @supabase/postgrest-js' },
  ]);
});

test('the report joins use and plans onto each row; the table shows them', (t) => {
  const home = aTemp(t, 'pe-home-');
  const repo = aTemp(t, 'pe-repo-');
  const now = new Date().toISOString();
  put(path.join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'vercel@market': true, 'supabase@market': true, 'idle@market': true } }));
  put(path.join(repo, 'package.json'), JSON.stringify({ devDependencies: { supabase: '^1.0.0' } }));
  transcript(home, slug(repo), [mcp('vercel', now), mcp('vercel', now)]);
  transcript(home, 'C--elsewhere', [mcp('vercel', now)]);

  let out = '';
  main(['--json'], { out: (s) => (out += s), err: () => {}, home, cwd: repo });
  const rows = Object.fromEntries(JSON.parse(out).map((row) => [row.id, [row.used, row.everywhere, row.planned]]));
  assert.deepEqual(rows, {
    'idle@market': [0, 0, null],
    'supabase@market': [0, 0, 'dependency supabase'],
    'vercel@market': [2, 2, null],
  });

  out = '';
  main([], { out: (s) => (out += s), err: () => {}, home, cwd: repo });
  const [header, ...lines] = out.trimEnd().split('\n');
  assert.deepEqual(header.split(/\s{2,}/).slice(-3), ['used', 'everywhere', 'planned']);
  assert.match(lines.find((line) => line.startsWith('supabase@market')), /dependency supabase$/);
});
