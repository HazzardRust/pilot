/**
 * bypass-discoverable S3 (spec 4; L2-L4, A6): the first auto-mode `Blocked:` item a repository posts
 * carries the bypass hint, recorded only once the post lands. Homes, claims and repositories are temp,
 * the deck is a stub; the real `~/.claude/pilot/bypass-told.json` is checked untouched at the end.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { postBlocked } = require('../lib/blocked.js');

const bypass = () => import('../../scripts/bypass.mjs');
const fixture = () => import('../../scripts/test/bypass-fixture.mjs');

const REAL_TOLD = path.join(os.homedir(), '.claude', 'pilot', 'bypass-told.json');
const shaOf = (file) => (fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'absent');
const REAL_BEFORE = shaOf(REAL_TOLD);

/** A deck with `repo` live that records each post's body; `refuse` makes it name no item. */
function stubDeck(repo, { refuse = false } = {}) {
  const bodies = [];
  return {
    bodies,
    runs: async () => ({ runs: [{ repo: repo, pid: 1 }] }),
    filedTicket: async () => null,
    post: async (item) => {
      bodies.push(item.body);
      return { content: [{ type: 'text', text: refuse ? 'The deck refused it.' : 'Posted itm_h' + bodies.length + ' to the deck.' }] };
    },
  };
}

/** A temp home, claims dir and real repository for one test. */
async function world(t) {
  const { aRepo, aTemp } = await fixture();
  return { home: aTemp(t, 'pilot-blkhint-home-'), claims: aTemp(t, 'pilot-blkhint-claims-'), repo: aRepo(t) };
}

const step = (repo, extra) => ({ repo: repo, command: 'gh pr ready 1', reason: 'outside the ticket', agent: 'pilot:pilot', session: 's1', source: 'denied', ...extra });

test('the first auto-mode item carries the hint', async (t) => {
  const { home, claims, repo } = await world(t);
  const { bypassHint } = await bypass();
  const hint = bypassHint(repo, 'blocked', { home });
  assert.match(hint, /pilot bypass on/);
  const deck = stubDeck(repo);

  assert.equal(await postBlocked(step(repo), { deck, claims, home }), 'itm_h1');
  assert.equal(await postBlocked(step(repo, { command: 'git push' }), { deck, claims, home }), 'itm_h2');

  assert.ok(deck.bodies[0].endsWith('\n\n' + hint), deck.bodies[0]);
  assert.doesNotMatch(deck.bodies[1], /pilot bypass on/);
  assert.equal(bypassHint(repo, 'blocked', { home }), null, 'told once it landed');
});

test('an ask-rule refusal never does', async (t) => {
  const { home, claims, repo } = await world(t);
  const { bypassHint } = await bypass();
  const deck = stubDeck(repo);

  assert.equal(await postBlocked(step(repo, { source: 'refused' }), { deck, claims, home }), 'itm_h1');

  assert.doesNotMatch(deck.bodies[0], /pilot bypass on/);
  assert.match(bypassHint(repo, 'blocked', { home }), /pilot bypass on/, 'still untold');
});

test('a failed post keeps the hint', async (t) => {
  const { home, claims, repo } = await world(t);
  const { bypassHint } = await bypass();

  assert.equal(await postBlocked(step(repo), { deck: stubDeck(repo, { refuse: true }), claims, home }), null);
  assert.match(bypassHint(repo, 'blocked', { home }), /pilot bypass on/, 'untold after the refused post');

  const deck = stubDeck(repo);
  assert.equal(await postBlocked(step(repo), { deck, claims, home }), 'itm_h1');
  assert.match(deck.bodies[0], /pilot bypass on/);
});

test('an opted-in or chosen repo gets none', async (t) => {
  const { home, claims, repo: opted } = await world(t);
  const { aRepo } = await fixture();
  const chose = aRepo(t);
  const { main, setBypass } = await bypass();
  setBypass(opted, true, { home });
  assert.equal(main(['off'], { cwd: chose, home, isTTY: false, env: {}, out: () => {}, err: () => {} }), 0);

  for (const repo of [opted, chose]) {
    const deck = stubDeck(repo);
    assert.equal(await postBlocked(step(repo, { session: repo }), { deck, claims, home }), 'itm_h1');
    assert.doesNotMatch(deck.bodies[0], /pilot bypass on/, repo);
  }
});

test('the real home is untouched', () => {
  assert.equal(shaOf(REAL_TOLD), REAL_BEFORE);
});
