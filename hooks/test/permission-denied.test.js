#!/usr/bin/env node
/**
 * gate-no-stall S1, spec 3 (L1-L4, L9): a call auto mode denies to a pilot lane, in a
 * directory with a live run, becomes one blocked item on the deck within that hook turn.
 *
 * `onDenied` is the `PermissionDenied` hook; `postBlocked` is the one place a blocked step
 * becomes a deck item. The first test runs the real deck client against a fake deck on a
 * free port, so `filedTicket` and the post go over HTTP as they do for real; the rest inject a
 * deck. Nothing here reaches the live deck on 4321, and every claim directory is scratch.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

const { onDenied } = require('../permission-denied.js');
const { deletesIn, itemFor, postBlocked } = require('../lib/blocked.js');

// Every denial is logged under `deckDir()` (crew-refusals S4): this file's logs go to a scratch store,
// set before any test runs, so neither an in-process hook nor a spawned one reaches the user's.
const STORE = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-denied-store-'));
const STORE_BEFORE = process.env.PILOT_DECK_DIR;
process.env.PILOT_DECK_DIR = STORE;
test.after(() => {
  if (STORE_BEFORE === undefined) delete process.env.PILOT_DECK_DIR;
  else process.env.PILOT_DECK_DIR = STORE_BEFORE;
  fs.rmSync(STORE, { recursive: true, force: true });
});

const REPO = path.join(os.tmpdir(), 'pilot-blocked-repo');
/** A claim holds its step this long (L3). */
const WINDOW_MS = 10 * 60 * 1000;

function scratchClaims(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-blocked-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** The event as Claude Code sends it when auto mode denies a Bash call. */
function denial(extra) {
  return {
    session_id: 'sess-1',
    cwd: REPO,
    permission_mode: 'auto',
    hook_event_name: 'PermissionDenied',
    tool_name: 'Bash',
    tool_input: { command: 'gh pr ready 576' },
    tool_use_id: 'toolu_1',
    reason: 'Marking a PR ready is outside the ticket the user gave',
    agent_type: 'pilot:pilot',
    ...extra,
  };
}

/** A deck injected as an object: one live run in REPO unless told otherwise, and every post kept. */
function fakeDeck({ live = true, ticket: ticket = { id: 'itm_ticket1' } } = {}) {
  const posts = [];
  return {
    posts,
    runs: async () => ({ runs: live ? [{ repo: REPO, pid: 1 }] : [] }),
    filedTicket: async () => ticket,
    post: async (args) => {
      posts.push(args);
      return { content: [{ type: 'text', text: 'Posted itm_blk' + posts.length + ' to the deck.' }] };
    },
  };
}

function step(extra) {
  return { repo: REPO, command: 'gh pr ready 576', reason: 'outside the ticket', agent: 'pilot:pilot', session: 'sess-1', ...extra };
}

/** A port nothing listens on: bound by the OS, then closed. */
async function closedPort() {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function pointDeckAt(t, port) {
  const before = process.env.PILOT_DECK_PORT;
  process.env.PILOT_DECK_PORT = String(port);
  t.after(() => {
    if (before === undefined) delete process.env.PILOT_DECK_PORT;
    else process.env.PILOT_DECK_PORT = before;
  });
}

test('a pilot session\'s denial in a live run posts one blocking item', async (t) => {
  const posts = [];
  const server = http.createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => { raw += chunk; });
    request.on('end', () => {
      const url = new URL(request.url, 'http://127.0.0.1');
      let answer = { error: 'no such route' };
      let status = 404;
      if (request.method === 'GET' && url.pathname === '/api/runs') {
        [status, answer] = [200, { runs: [{ repo: REPO, pid: process.pid }] }];
      } else if (request.method === 'GET' && url.pathname === '/api/tickets' && url.searchParams.get('repo') === REPO) {
        [status, answer] = [200, { live: { id: 'itm_live', title: 'the live ticket' }, red: [], filed: { id: 'itm_live' } }];
      } else if (request.method === 'POST' && url.pathname === '/api/tool') {
        const call = JSON.parse(raw);
        posts.push(call);
        [status, answer] = [200, { content: [{ type: 'text', text: 'Posted itm_blocked to the deck.' }] }];
      }
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(answer));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  pointDeckAt(t, server.address().port);

  const out = await onDenied(denial(), { claims: scratchClaims(t), env: {} });

  assert.strictEqual(out, null, 'a denial stays a denial: the hook never answers retry');
  assert.strictEqual(posts.length, 1);
  assert.strictEqual(posts[0].name, 'deck_post');
  const item = posts[0].arguments;
  assert.strictEqual(item.kind, 'question');
  assert.strictEqual(item.blocking, true);
  assert.strictEqual(item.ticket, 'itm_live');
  assert.strictEqual(item.title, 'Blocked: gh pr ready 576');
  assert.match(item.body, /gh pr ready 576/);
  assert.match(item.body, /Marking a PR ready is outside the ticket the user gave/);
  assert.match(item.body, /pilot:pilot/);
  assert.deepStrictEqual(item.options, ['I ran it', 'Skip it']);
  assert.strictEqual(item.recommended, 'Skip it');
  assert.strictEqual(item.repo, REPO);
});

test('the same command denied again posts nothing', async (t) => {
  const deck = fakeDeck();
  const claims = scratchClaims(t);
  assert.strictEqual(await postBlocked(step(), { deck, claims }), 'itm_blk1');
  assert.strictEqual(await postBlocked(step(), { deck, claims }), null);
  assert.strictEqual(deck.posts.length, 1);
  // Another command, or the same one in another session, is a step of its own.
  assert.strictEqual(await postBlocked(step({ command: 'git push origin main' }), { deck, claims }), 'itm_blk2');
  assert.strictEqual(await postBlocked(step({ session: 'sess-2' }), { deck, claims }), 'itm_blk3');
});

test('a crew agent\'s denial posts too, another plugin\'s agent does not', async (t) => {
  const crew = fakeDeck();
  await onDenied(denial({ agent_id: 'a1', agent_type: 'pilot:pilot-qa' }), { deck: crew, claims: scratchClaims(t), env: {} });
  assert.strictEqual(crew.posts.length, 1);
  assert.match(crew.posts[0].body, /pilot:pilot-qa/);

  const other = fakeDeck();
  for (const extra of [
    { agent_id: 'a2', agent_type: 'other:agent' },
    { agent_id: 'a3', agent_type: 'Explore' },
    { agent_type: undefined },
    { agent_type: 'other:pilot' },
  ]) {
    const out = await onDenied(denial(extra), { deck: other, claims: scratchClaims(t), env: {} });
    assert.strictEqual(out, null);
  }
  assert.strictEqual(other.posts.length, 0);
});

test('no live run, or a deck that does not answer, posts nothing and throws nothing', async (t) => {
  const idle = fakeDeck({ live: false });
  assert.strictEqual(await postBlocked(step(), { deck: idle, claims: scratchClaims(t) }), null);
  assert.strictEqual(idle.posts.length, 0);

  const down = { runs: () => Promise.reject(new Error('ECONNREFUSED')), filedTicket: async () => null, post: async () => assert.fail('posted') };
  assert.strictEqual(await postBlocked(step(), { deck: down, claims: scratchClaims(t) }), null);

  const refusing = fakeDeck();
  refusing.post = () => Promise.reject(new Error('the deck refused it'));
  const claims = scratchClaims(t);
  assert.strictEqual(await postBlocked(step(), { deck: refusing, claims }), null);
  // A post that failed is not claimed: the next denial of that command may post.
  const working = fakeDeck();
  assert.strictEqual(await postBlocked(step(), { deck: working, claims }), 'itm_blk1');

  // The real client against a port nothing listens on.
  pointDeckAt(t, await closedPort());
  assert.strictEqual(await postBlocked(step(), { claims: scratchClaims(t) }), null);
});

test('no live ticket posts a plain question', async (t) => {
  const deck = fakeDeck({ ticket: null });
  assert.strictEqual(await postBlocked(step(), { deck, claims: scratchClaims(t) }), 'itm_blk1');
  assert.strictEqual(deck.posts.length, 1);
  const item = deck.posts[0];
  assert.strictEqual(item.kind, 'question');
  assert.ok(!('ticket' in item), 'no ticket to name');
  assert.ok(!('blocking' in item), 'a blocking question needs a ticket');
});

test('a tool other than Bash is named by its tool name', async (t) => {
  const deck = fakeDeck();
  await onDenied(
    denial({ tool_name: 'mcp__github__merge_pull_request', tool_input: { pull_number: 576 } }),
    { deck, claims: scratchClaims(t), env: {} },
  );
  assert.strictEqual(deck.posts.length, 1);
  assert.strictEqual(deck.posts[0].title, 'Blocked: mcp__github__merge_pull_request');
});

test('hooks.json registers the hook under PermissionDenied for every tool', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks.json'), 'utf8'));
  const lanes = manifest.hooks.PermissionDenied;
  assert.strictEqual(lanes.length, 1);
  assert.strictEqual(lanes[0].id, 'denied:any:blocked-item');
  assert.strictEqual(lanes[0].matcher, undefined, 'no matcher: a denial of any tool is a blocked step');
  assert.match(lanes[0].hooks[0].command, /hooks\/permission-denied\.js/);
  assert.strictEqual(lanes[0].hooks[0].timeout, 5);
});

test('a hook killed between its claim and its post does not hold the step for good', async (t) => {
  const claims = scratchClaims(t);
  const hung = fakeDeck();
  hung.post = () => new Promise(() => {}); // the deck never answers, and the harness kills the hook
  postBlocked(step(), { deck: hung, claims });
  await new Promise((resolve) => setImmediate(resolve));
  const later = fakeDeck();
  assert.strictEqual(await postBlocked(step(), { deck: later, claims }), null, 'still in flight: not posted twice');
  assert.strictEqual(await postBlocked(step(), { deck: later, claims, now: () => Date.now() + 120000 }), null, 'within the window: held');
  assert.strictEqual(await postBlocked(step(), { deck: later, claims, now: () => Date.now() + WINDOW_MS + 1000 }), 'itm_blk1');
});

test('a posted claim past the window posts again', async (t) => {
  const claims = scratchClaims(t);
  const deck = fakeDeck();
  assert.strictEqual(await postBlocked(step(), { deck, claims }), 'itm_blk1');
  assert.strictEqual(await postBlocked(step(), { deck, claims, now: () => Date.now() + 120000 }), null, 'within the window: held');
  assert.strictEqual(await postBlocked(step(), { deck, claims, now: () => Date.now() + WINDOW_MS + 1000 }), 'itm_blk2');
  assert.strictEqual(await postBlocked(step(), { deck, claims }), null, 'the new claim holds its own window');
});

test('a caller that already found the run live is not asked about it again', async (t) => {
  const deck = fakeDeck();
  deck.runs = () => assert.fail('runs() asked a second time');
  assert.strictEqual(await postBlocked(step(), { deck, claims: scratchClaims(t), live: true }), 'itm_blk1');
});

test('a long command is cut to 80 characters in the title and whole in the body', async (t) => {
  const deck = fakeDeck();
  const command = 'x'.repeat(1000);
  assert.strictEqual(await postBlocked(step({ command, shell: 'bash' }), { deck, claims: scratchClaims(t) }), 'itm_blk1');
  assert.strictEqual(deck.posts[0].title, 'Blocked: ' + 'x'.repeat(80));
  assert.ok(deck.posts[0].body.includes('\n```bash\n' + command + '\n```\n'), 'the body carries all of it');
});

// standard-steps S2, spec 8 (A4, A10): the box names the shell, the folder, what it does and any delete it recognises.

test('a PowerShell denial arrives whole, with its shell, folder and description', async (t) => {
  const deck = fakeDeck();
  const command = 'Get-ChildItem C:\\tmp |\n  Remove-Item -Recurse';
  await onDenied(denial({ tool_name: 'PowerShell', tool_input: { command, description: 'Clear the\n\n```\nscratch folder' } }), { deck, claims: scratchClaims(t), env: {} });
  const { title, body } = deck.posts[0];
  assert.ok(title.startsWith('Blocked: Get-ChildItem'), title);
  assert.ok(body.includes('**Runs in:** PowerShell, in `' + REPO + '`'), body);
  assert.ok(body.includes("**What it does, in the agent's words:** Clear the ``` scratch folder\n"), 'on one line, so it opens no fence');
  assert.ok(body.includes('**Deletes:** yes, it contains `Remove-Item`'), body);
  assert.ok(body.includes('\n```powershell\n' + command + '\n```\n'), body);
});

test('a call with no description, and no delete it knows, says so', () => {
  const { body } = itemFor(step({ shell: 'bash', source: 'denied' }), null, null);
  assert.match(body, /The agent gave no description/);
  assert.match(body, /\*\*Deletes:\*\* none recognised; this is not a guarantee/);
});

test('a command holding backticks stays in one box', () => {
  const command = "cat <<'EOF'\n````md\n```\nx\n````\nEOF";
  const { body } = itemFor(step({ command, shell: 'bash', source: 'denied' }), null, null);
  assert.ok(body.includes('\n`````bash\n' + command + '\n`````\n'), body);
});

test("a command the deck can't keep still reaches the user", () => {
  const secret = 'ghp_' + 'a'.repeat(36);
  for (const extra of [
    { command: 'curl -H "Authorization: Bearer ' + secret + '" x' },
    { command: 'npm publish', description: 'Publish with ' + secret },
    { command: 'npm publish', reason: 'x'.repeat(590) + ' ' + secret },
  ]) {
    const item = itemFor(step({ shell: 'bash', source: 'denied', ...extra }), { id: 'itm_t' }, null);
    assert.strictEqual(item.title, 'Blocked: a command was withheld');
    assert.match(item.body, /holds what looks like a credential/);
    assert.ok(!item.body.includes('ghp_') && !item.body.includes(extra.command), 'neither the command nor the secret');
    assert.ok(extra.reason || item.body.includes('Reason: outside the ticket'), 'the reason stays');
  }
  const long = itemFor(step({ command: 'echo ' + 'é'.repeat(33000), shell: 'bash', source: 'denied' }), null, null);
  assert.strictEqual(long.title, 'Blocked: a command was withheld');
  assert.match(long.body, /it is 33005 characters long, too long for the deck to keep/, 'the limit is in bytes');
  assert.match(long.body, /Reason: outside the ticket/);
  assert.ok(!long.body.includes('éé'));
});

test('deletesIn names the delete it recognises, as written', () => {
  const cases = {
    'cd x && rm -rf y': 'rm', 'cmd //c rmdir n': 'rmdir', 'del /q a': 'del', 'erase a': 'erase', 'remove-item a': 'remove-item', 'unlink a': 'unlink',
    'git -C "a b" clean -fd': 'git -C "a b" clean', 'git reset -q --hard HEAD': 'git reset -q --hard', 'git branch -D a': 'git branch -D',
    'git worktree remove a': 'git worktree remove', 'gh pr merge --delete-branch': '--delete-branch', 'psql -c "DROP TABLE a"': 'DROP TABLE',
    'delete from a': 'delete from', 'truncate -s 0 a': 'truncate',
    'docker run --rm a': null, 'git branch --merged': null, 'npm run form': null, 'git commit -m "clean up"': null, 'cat del.txt': null, '': null,
  };
  for (const [command, match] of Object.entries(cases)) assert.strictEqual(deletesIn(command), match, command);
});

test('the hook run as a process posts the denial and says nothing', async (t) => {
  const posts = [];
  const server = http.createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => { raw += chunk; });
    request.on('end', () => {
      const url = new URL(request.url, 'http://127.0.0.1');
      let answer = { error: 'no such route' };
      if (url.pathname === '/api/runs') answer = { runs: [{ repo: REPO, pid: process.pid }] };
      else if (url.pathname === '/api/tickets') answer = { live: { id: 'itm_live' }, red: [], filed: { id: 'itm_live' } };
      else if (url.pathname === '/api/tool') {
        posts.push(JSON.parse(raw));
        answer = { content: [{ type: 'text', text: 'Posted itm_blocked to the deck.' }] };
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(answer));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const tmp = scratchClaims(t); // the hook's own claims go under os.tmpdir(), so under this
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'permission-denied.js')], {
    env: { ...process.env, PILOT_DECK_PORT: String(server.address().port), CLAUDE_PROJECT_DIR: '', TEMP: tmp, TMP: tmp, TMPDIR: tmp },
  });
  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stdin.end(JSON.stringify(denial({ session_id: 'sess-process' })));
  const code = await new Promise((resolve) => child.on('exit', resolve));
  assert.strictEqual(code, 0);
  assert.strictEqual(stdout, '', 'a denial stays a denial');
  assert.strictEqual(posts.length, 1);
  assert.strictEqual(posts[0].arguments.title, 'Blocked: gh pr ready 576');
  assert.strictEqual(posts[0].arguments.ticket, 'itm_live');
});

test('a post the deck answered without an item id gives its claim back', async (t) => {
  const claims = scratchClaims(t);
  const odd = fakeDeck();
  odd.post = async () => ({ content: [{ type: 'text', text: 'something else' }] });
  assert.strictEqual(await postBlocked(step(), { deck: odd, claims }), null);
  assert.strictEqual(await postBlocked(step(), { deck: fakeDeck(), claims }), 'itm_blk1');
});

// blocked-yellow-yields S6, spec 7 (A2): the item is filed under the denied lane's ticket, which the deck names.

test('the hook posts on the filed ticket', async (t) => {
  const posts = [];
  const asked = [];
  const server = http.createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => { raw += chunk; });
    request.on('end', () => {
      const url = new URL(request.url, 'http://127.0.0.1');
      let answer = { error: 'no such route' };
      if (url.pathname === '/api/runs') answer = { runs: [{ repo: REPO, pid: process.pid }] };
      else if (url.pathname === '/api/tickets') {
        const agent = url.searchParams.get('agent');
        asked.push(agent);
        // The live red ticket is `itm_red`; only the implementer's lane has a ticket on file.
        answer = { live: { id: 'itm_red' }, red: [], filed: agent === 'pilot:pilot-implementer' ? { id: 'Y' } : null };
      } else if (url.pathname === '/api/tool') {
        posts.push(JSON.parse(raw).arguments);
        answer = { content: [{ type: 'text', text: 'Posted itm_blocked to the deck.' }] };
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(answer));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  pointDeckAt(t, server.address().port);

  await onDenied(denial({ agent_id: 'a1', agent_type: 'pilot:pilot-implementer' }), { claims: scratchClaims(t), env: {} });
  assert.deepStrictEqual(asked, ['pilot:pilot-implementer'], 'the deck is asked by agent type');
  assert.strictEqual(posts.length, 1);
  assert.strictEqual(posts[0].ticket, 'Y', 'the co-pilot\'s ticket, not the live red one');
  assert.strictEqual(posts[0].blocking, true);

  await onDenied(denial({ agent_id: 'a2', agent_type: 'pilot:pilot-qa' }), { claims: scratchClaims(t), env: {} });
  assert.strictEqual(posts.length, 2);
  assert.ok(!('ticket' in posts[1]), 'none filed: a plain question, never the live red ticket');
  assert.ok(!('blocking' in posts[1]));
});

// gate-no-stall S7, spec 6 (added): a denial's item says auto mode denied it.

test("a denial's item says auto mode denied it", async (t) => {
  const deck = fakeDeck();
  await onDenied(denial(), { deck, claims: scratchClaims(t), env: {} });
  assert.strictEqual(deck.posts.length, 1);
  assert.match(deck.posts[0].body, /^Auto mode denied this call, so it was not run/);
});

test('a refused edit is a question', async (t) => {
  for (const tool of ['Edit', 'Write', 'NotebookEdit']) {
    const deck = fakeDeck();
    const out = await onDenied(
      denial({ tool_name: tool, tool_input: { file_path: path.join(REPO, 'agents', 'pilot.md') }, agent_id: 'a1', agent_type: 'pilot:pilot-implementer' }),
      { deck, claims: scratchClaims(t), env: {} },
    );
    assert.strictEqual(out, null, `${tool}: a denial stays a denial`);
    assert.deepStrictEqual(deck.posts, [], `${tool}: A5, the agent asks main instead`);
  }
  const deck = fakeDeck();
  await onDenied(denial({ agent_id: 'a1', agent_type: 'pilot:pilot-implementer' }), { deck, claims: scratchClaims(t), env: {} });
  assert.strictEqual(deck.posts.length, 1, 'a Bash denial still posts');
  assert.strictEqual(deck.posts[0].title, 'Blocked: gh pr ready 576');
});

// blocked-steps S1, spec 1 (L1-L3): a no-verdict posts only when the same call meets it twice in a window.

/** The reason auto mode gives when its classifier gave no verdict, as a deck item (itm_4a138a675b88) quotes it. */
function noVerdict(extra) {
  return denial({ agent_id: 'a1', agent_type: 'pilot:pilot-co-pilot', reason: 'Classifier unavailable', ...extra });
}

test('a no-verdict whose reissue ran posts nothing', async (t) => {
  const deck = fakeDeck();
  const out = await onDenied(noVerdict(), { deck, claims: scratchClaims(t), env: {} });
  assert.strictEqual(out, null, 'a denial stays a denial');
  assert.strictEqual(deck.posts.length, 0);
});

test('a second no-verdict of the same call posts once', async (t) => {
  const deck = fakeDeck();
  const claims = scratchClaims(t);
  await onDenied(noVerdict(), { deck, claims, env: {} });
  await onDenied(noVerdict(), { deck, claims, env: {} });
  assert.strictEqual(deck.posts.length, 1);
  assert.match(deck.posts[0].body, /^Auto mode denied this call, so it was not run/);
  assert.match(deck.posts[0].body, /Reason: Classifier unavailable/);
});

test('a claims path that is a file still posts', async (t) => {
  const claims = path.join(scratchClaims(t), 'a-file');
  fs.writeFileSync(claims, '');
  const denied = fakeDeck();
  await onDenied(denial(), { deck: denied, claims, env: {} });
  assert.strictEqual(denied.posts.length, 1, 'a denied step posts');
  const unsure = fakeDeck();
  await onDenied(noVerdict(), { deck: unsure, claims, env: {} });
  assert.strictEqual(unsure.posts.length, 1, 'a first no-verdict posts: its marker cannot be written');
});

test('two different SendMessage no-verdicts are two calls', async (t) => {
  const deck = fakeDeck();
  const claims = scratchClaims(t);
  await onDenied(noVerdict({ tool_name: 'SendMessage', tool_input: { to: 'main', message: 'first question' } }), { deck, claims, env: {} });
  await onDenied(noVerdict({ tool_name: 'SendMessage', tool_input: { to: 'main', message: 'second question' } }), { deck, claims, env: {} });
  assert.strictEqual(deck.posts.length, 0);
});

test("a PowerShell no-verdict is keyed by its command", async (t) => {
  const deck = fakeDeck();
  const claims = scratchClaims(t);
  const input = (description) => ({ tool_name: 'PowerShell', tool_input: { command: 'pilot wait', description } });
  await onDenied(noVerdict(input('wait')), { deck, claims, env: {} });
  await onDenied(noVerdict(input('wait again')), { deck, claims, env: {} });
  assert.strictEqual(deck.posts.length, 1, 'the reissue with another description is the same call');
});

test('a no-verdict is one call per command and per window', async (t) => {
  const deck = fakeDeck();
  const claims = scratchClaims(t);
  const past = () => Date.now() + WINDOW_MS + 1000;
  await onDenied(noVerdict({ tool_input: { command: 'pilot wait', description: 'wait' } }), { deck, claims, env: {} });
  // The reissue names the same command with another description: the same call, so it posts.
  await onDenied(noVerdict({ tool_input: { command: 'pilot wait', description: 'wait again' } }), { deck, claims, env: {} });
  assert.strictEqual(deck.posts.length, 1);
  await onDenied(noVerdict({ tool_input: { command: 'pilot wait' } }), { deck, claims, env: {} });
  assert.strictEqual(deck.posts.length, 1, 'a third sight in the window is held by the claim');
  await onDenied(noVerdict({ tool_input: { command: 'pilot wait' } }), { deck, claims, env: {}, now: past });
  assert.strictEqual(deck.posts.length, 1, 'past the window it is a first sight again');
});

test('a refusal with a verdict still posts at once', async (t) => {
  for (const reason of [
    '[Merge Without Review]',
    'The server-side auto mode classifier judged this action dangerous (it gave no explanation)',
  ]) {
    const deck = fakeDeck();
    await onDenied(noVerdict({ reason }), { deck, claims: scratchClaims(t), env: {} });
    assert.strictEqual(deck.posts.length, 1, reason);
  }
});

// crew-refusals S4, spec 6 (A4, L9): every denial lands in the classifier log; the post is unchanged.

const readLog = async (dir) => (await import('../../deck/classifier-log.mjs')).readRefusals({ dir });

test('a denial with no live run, outside a pilot lane, is logged', async (t) => {
  const logDir = scratchClaims(t);
  const deck = fakeDeck({ live: false });
  const out = await onDenied(denial({ agent_type: undefined }), { deck, claims: scratchClaims(t), env: {}, logDir });
  assert.strictEqual(out, null);
  assert.strictEqual(deck.posts.length, 0);
  const log = await readLog(logDir);
  assert.strictEqual(log.length, 1);
  assert.strictEqual(log[0].agent, 'main');
  assert.strictEqual(log[0].reason, 'Marking a PR ready is outside the ticket the user gave');
  assert.strictEqual(log[0].command, 'gh pr ready 576');
  assert.strictEqual(log[0].tool, 'Bash');
  assert.strictEqual(log[0].repo, REPO);
  assert.strictEqual(log[0].ticket, null);
});

test("a pilot lane's posted denial is logged under its ticket", async (t) => {
  const logDir = scratchClaims(t);
  const deck = fakeDeck({ ticket: { id: 'itm_filed' } });
  await onDenied(denial({ agent_id: 'a1', agent_type: 'pilot:pilot-qa' }), { deck, claims: scratchClaims(t), env: {}, logDir });
  assert.strictEqual(deck.posts.length, 1);
  const log = await readLog(logDir);
  assert.deepStrictEqual(log.map((r) => [r.agent, r.ticket]), [['pilot:pilot-qa', 'itm_filed']]);
});

test('a no-verdict is tagged, a refusal is not', async (t) => {
  const logDir = scratchClaims(t);
  await onDenied(noVerdict(), { deck: fakeDeck(), claims: scratchClaims(t), env: {}, logDir });
  await onDenied(denial({ tool_name: 'Edit', tool_input: { file_path: 'x' }, agent_type: undefined }), { deck: fakeDeck(), claims: scratchClaims(t), env: {}, logDir });
  const log = await readLog(logDir);
  assert.deepStrictEqual(log.map((r) => [r.tool, r.verdict]), [['Bash', 'no-verdict'], ['Edit', 'refused']]);
});

test('a log that cannot be written changes nothing else', async (t) => {
  const logDir = path.join(scratchClaims(t), 'a-file');
  fs.writeFileSync(logDir, '');
  const deck = fakeDeck();
  const out = await onDenied(denial(), { deck, claims: scratchClaims(t), env: {}, logDir });
  assert.strictEqual(out, null);
  assert.strictEqual(deck.posts.length, 1, "a lane's refusal still posts");
});
