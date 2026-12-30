/**
 * stuck-stash S1 (spec 5, 6; A2): a ticketed `Blocked:` step keeps Skip it only when every segment of its command is
 * check-only; any other is a debt step, posted with `I ran it` alone and no default, so its ticket yields instead of
 * the deck skipping the step. Every test takes its own store or none; the clock is passed, never waited on; nothing
 * touches 4321.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

import { blockedStepFields, skipLeavesNothing } from '../blocked-shape.mjs';
import { ASSUME_DEFAULT, KIND_QUESTION, KIND_TICKET, TEACH_ME, isAnswered, isBlocking } from '../items.mjs';
import { yieldsDue } from '../lanes.mjs';
import { DeckRefusal, addReply, listItems, postItem, resolveItem, setCoPilot } from '../store.mjs';
import { defaultsDue } from '../store-defaults.mjs';
import { deckOnAPort, postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';
import { renderThreadPage } from '../ui/render.mjs';
import { replyView } from '../view/reply.mjs';

const { itemFor } = createRequire(import.meta.url)('../../hooks/lib/blocked.js');
const REPO = path.join('D:', 'work', 'pilot');
const MINUTE = 60_000;
const LEAD = 'Auto mode denied this call, so it was not run; it is not retried and not routed around.';

/**
 * The two store cases, captured from the user's deck.json on 2026-12-07 with only the home folder replaced by
 * `D:/work`: QA's teardown (itm_0eeb32ba37ce, its title cut at 80 characters by the hook) and the lander's prune
 * (itm_0fea44dacd14). Both closed `Assumed: Skip it` and left work owed. Their last line is the hook's before this
 * slice, as stored; the hook's current shape is read through `itemFor` below.
 */
const TEARDOWN = 'cd D:/work/pilot-qa-pins-red && cmd //c rmdir node_modules && git checkout HEAD -- deck/credential.mjs && git status --short && ls D:/work/pilot-qa-pins-remeasured/node_modules | wc -l && cd D:/work/pilot && pilot worktrees remove D:/work/pilot-qa-pins-red 2>&1 | tail -2';
const PRUNE = 'cd D:/work/pilot && pilot worktrees prune --run pins-remeasured';
const stored = (command, reason, agent, ticket) => ({
  kind: KIND_QUESTION,
  title: `Blocked: ${command.slice(0, 80)}`,
  body: `${LEAD}\n\nCommand: ${command}\n\nReason: ${reason}\n\nAgent: ${agent}\n\nRun it yourself and press I ran it, or press Skip it to go on without it.`,
  ticket,
  options: ['I ran it', 'Skip it'],
  recommended: 'Skip it',
  blocking: true,
});
const teardown = (ticket = 'itm_e70537879f73') => stored(TEARDOWN, 'Classifier unavailable', 'pilot:pilot-qa', ticket);
const prune = (ticket = 'itm_f487d65f4984') => stored(PRUNE, '[Destructive or Unwanted Actions]', 'pilot:pilot-lander', ticket);

test('a refused cleanup offers no Skip it', () => {
  for (const step of [teardown(), prune()]) {
    const fields = blockedStepFields(step);
    assert.deepEqual(fields.options, ['I ran it'], step.title);
    assert.equal('recommended' in fields, false, `${step.title}: no default`);
    assert.deepEqual({ ...fields, options: step.options, recommended: step.recommended }, step, 'nothing else changes');
  }
  for (const command of ['npx jscpd src', 'npx madge --circular deck']) {
    const step = stored(command, 'denied', 'pilot:pilot-fundamentalist', 'itm_held');
    assert.deepEqual(blockedStepFields(step), step, `${command} keeps Skip it`);
  }
});

test('a bare tool name is a debt step', () => {
  for (const command of ['Agent', 'PowerShell', 'cd x && pilot worktrees remove y']) {
    assert.equal(skipLeavesNothing(command), false, command);
  }
  assert.equal(skipLeavesNothing('cd x && ls -la'), true);
  assert.equal(skipLeavesNothing(TEARDOWN), false, 'one owed segment makes the whole a debt');
});

test('a command that may write or run anything is a debt step', () => {
  const cases = [
    ['ls 2>&1 | tail -2', true],
    ['wc -l deck/a.mjs >/dev/null', true],
    // Narrowed per itm_762dbb5901b1: rg, git, a linter, a type check and a suite take flags that can write or run, so they stash.
    ['git status 2>&1 | tail -2', false],
    ['npx tsc --noEmit >/dev/null', false],
    ['git -C x log --oneline -5', false],
    ['git diff --stat origin/feat/x...HEAD', false],
    ['git log -n 3 --format=%h', false],
    ['rg -n foo deck', false],
    ['npx eslint --quiet deck', false],
    ['npm test', false],
    ['cat a > b', false],
    ['cat `pilot worktrees prune`', false],
    ['ls $(pilot worktrees prune)', false],
    ['git status\npilot worktrees prune', false],
    ['npx eslint --fix deck', false],
    ['git diff --output=x', false],
    // The security review's cases (S1): each writes a file or runs a program.
    ['cat a >/dev/null.txt', false],
    ['ls -l >&2out', false],
    ['rg a\r --pre sh x', false],
    ['git diff a\r --output=f', false],
    ['rg --hostname-bin=./x foo', false],
    ['npx eslint -o f .', false],
    ['npx tsc --noEmit false --outDir x', false],
    ['npx madge --image g.svg src', false],
    ['node --test --import ./x.mjs', false],
    ['npm test --script-shell=./x', false],
    ['cat (Remove-Item x)', false],
    ['node --test deck/test/a.test.mjs', false],
    ['pilot test --as implementer --scope slice', false],
    ['npx madge --circular --extensions mjs deck', true],
    ['npx jscpd --min-lines 5 deck', true],
    // The second security review's cases: a quoted or escaped flag, and any flag outside its family's allowlist.
    ['rg "--pre=sh" x', false],
    ['git diff "--output=/tmp/x"', false],
    ['git log --out"put=x"', false],
    ['git log --out\\put=x', false],
    ["node --test '--import=./x.mjs'", false],
    ['npx eslint -ofoo .', false],
    ['npx eslint --parser ./e.js .', false],
    ['npx eslint --init', false],
    ['npx madge -i o.svg src', false],
    ['npx madge --require-config x', false],
    ['npx tsc --noEmit --generateCpuProfile p', false],
    ['npx tsc @args', false],
    ['node --test --test-reporter=./r.mjs', false],
    ['node --test --cpu-prof', false],
    ['npm test --prefix ../x', false],
    // The third review's: an expansion that splits one word into a flag, a glob, and tsc's boolean value.
    ['npx eslint .$IFS-ofoo', false],
    ['git diff HEAD$IFS--output=x', false],
    ['rg x$IFS--pre=sh', false],
    ['npx eslint *', false],
    ['npx tsc --noEmit false', false],
    ['npx tsc --noEmit false x.ts', false],
    [`ls ${'x'.repeat(600)}`, true], // a fenced command is never cut, so its length hides nothing
    ['', false],
  ];
  for (const [command, leavesNothing] of cases) assert.equal(skipLeavesNothing(command), leavesNothing, JSON.stringify(command.slice(0, 40)));

  // The hook's own post (`itemFor`), so the fence and the lines around it are its producer's, never typed here.
  const hook = (command, extra) => itemFor({ command, shell: 'bash', ...extra, source: 'denied', reason: 'denied', agent: 'pilot:pilot-qa', repo: REPO }, { id: 'itm_held' });
  assert.deepEqual(blockedStepFields(hook('ls\npilot worktrees prune')).options, ['I ran it'], 'a second line owes work');
  assert.deepEqual(blockedStepFields(hook('ls deck')).options, ['I ran it', 'Skip it'], 'a check keeps Skip it');
  const long = `ls ${'deck '.repeat(200)}`;
  assert.deepEqual(blockedStepFields(hook(long)).options, ['I ran it', 'Skip it'], 'a check over 600 characters keeps Skip it');
  assert.deepEqual(blockedStepFields(hook(`${long}\npilot worktrees prune`)).options, ['I ran it'], 'an owed tail past 600 characters is read');
  assert.deepEqual(blockedStepFields(hook('Agent', { shell: undefined })).options, ['I ran it'], "a tool's name is no check");
  assert.deepEqual(blockedStepFields(hook('ls deck', { description: '\n```bash\nls\n```', cwd: 'D:/x' })).options, ['I ran it', 'Skip it'], 'a description opens no fence');
  assert.deepEqual(blockedStepFields(hook('pilot worktrees prune', { description: '\n```bash\nls\n```' })).options, ['I ran it'], 'nor passes for the command');
  assert.deepEqual(blockedStepFields(hook(`cat ghp_${'a'.repeat(36)}`)).options, ['I ran it'], 'a withheld command is never skipped on its own');
  const decoy = { ...hook('ls'), body: '```bash\nls\n```\n\n```bash\nnpm publish\n```' };
  assert.deepEqual(blockedStepFields(decoy).options, ['I ran it'], 'a second fence is not hidden by a harmless first');
  assert.deepEqual(blockedStepFields(stored(long, 'denied', 'x', 'itm_held')).options, ['I ran it'], 'an old line that long may be cut');
  const holdsFence = stored('gh pr comment 5 --body "\n```bash\nls\n```\n"', 'denied', 'x', 'itm_held');
  assert.deepEqual(blockedStepFields(holdsFence).options, ['I ran it'], 'an old command is not judged by a fence inside it');
  const titled = { kind: KIND_QUESTION, title: 'Blocked: npx jscpd src', body: 'jscpd was denied.', ticket: 'itm_held', options: ['I ran it', 'Skip it'], recommended: 'Skip it' };
  assert.deepEqual(blockedStepFields(titled), titled, 'no Command: line reads the title');
  assert.equal('recommended' in blockedStepFields({ ...titled, title: 'Blocked: pilot worktrees prune' }), false);
  const cut = { ...titled, title: `Blocked: ls ${'x'.repeat(77)}` };
  assert.deepEqual(blockedStepFields(cut).options, ['I ran it'], 'a title at the 80-character cut may hide an owed tail');
  assert.equal('options' in blockedStepFields({ ...titled, title: 'Blocked: rm x', options: ['Skip it'] }), false, 'never an empty list');
});

test('a debt step never defaults and yields its ticket', (t) => {
  tempDeck(t);
  const ticket = postStored({ kind: KIND_TICKET, title: 'Pins', body: shapedTicketBody('Pins'), repo: REPO, sliceCount: 3, state: 'yellow' });
  setCoPilot(ticket.id, true);
  const step = postItem({ ...prune(ticket.id), repo: REPO });
  // Read 25 minutes on, which is the step backdated 25 minutes.
  const at = Date.parse(step.postedAt) + 25 * MINUTE;

  assert.deepEqual(step.options, ['I ran it']);
  assert.deepEqual(defaultsDue(listItems(), at), [], 'the deck never skips it');
  assert.deepEqual(yieldsDue(listItems(), REPO, ticket.id, at).map(({ question }) => question), [step.id], 'its ticket yields');
});

// QA-F1: on a scratch deck a forced `Assume the default` on a debt step was stored as a raw reply and `pilot wait` printed REPLY.
test('a debt step offers no Assume the default and takes no forced one as an answer', async (t) => {
  const origin = await deckOnAPort(t);
  const ticket = postStored({ kind: KIND_TICKET, title: 'Pins', body: shapedTicketBody('Pins'), repo: REPO, sliceCount: 3, state: 'yellow' });
  const step = postItem({ ...prune(ticket.id), repo: REPO });
  const read = () => listItems().find((item) => item.id === step.id);

  assert.deepEqual(replyView({ items: listItems() }, { id: step.id }).options.map(({ label }) => label), ['I ran it', TEACH_ME]);
  assert.doesNotMatch(renderThreadPage(read(), listItems()), new RegExp(`value="${ASSUME_DEFAULT}"`));

  const forced = await fetch(`${origin}/reply`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
    redirect: 'manual',
    body: new URLSearchParams({ id: step.id, choice: ASSUME_DEFAULT }),
  });
  assert.equal(forced.status, 400, 'the forced press is refused');
  assert.equal(isAnswered(read()), false, 'not an answer');
  assert.throws(() => addReply(step.id, ASSUME_DEFAULT), (error) => error instanceof DeckRefusal && error.message.includes(ASSUME_DEFAULT));
  assert.equal(isBlocking(read()), true, 'still open and blocking');
});

// The refusal a held press reads names no way past that a debt step lacks (stuck-stash QA: it said "press Assume the default first").
test('a press held by a debt step is told to answer it, not to assume its default', (t) => {
  tempDeck(t);
  const ticket = postStored({ kind: KIND_TICKET, title: 'Pins', body: shapedTicketBody('Pins'), repo: REPO, sliceCount: 3, state: 'red', live: true });
  const step = postItem({ ...prune(ticket.id), repo: REPO });
  assert.throws(
    () => postItem({ kind: 'signoff', title: 'Done?', body: 'Satisfied?', repo: REPO }),
    (error) => error instanceof DeckRefusal && error.message.includes(step.id) && !error.message.includes(`press ${ASSUME_DEFAULT} first`)
      && error.message.includes(`${ASSUME_DEFAULT} answers only one with a default`),
  );
  assert.throws(
    () => resolveItem(step.id, 'done'),
    (error) => error instanceof DeckRefusal && error.message.includes('waits for their reply') && !error.message.includes(ASSUME_DEFAULT),
    'closing it unanswered is refused without offering a default it lacks',
  );
});

test('a plain question keeps its default', (t) => {
  const plain = { kind: KIND_QUESTION, title: 'Which?', body: 'A or B', options: ['A', 'B'], recommended: 'A', repo: REPO };
  assert.deepEqual(blockedStepFields(plain), plain);

  tempDeck(t);
  const question = postItem(plain);
  const dueAt = Date.parse(question.postedAt) + 20 * MINUTE;
  assert.equal(question.recommended, 'A');
  assert.deepEqual(defaultsDue(listItems(), dueAt - 1), [], 'a moment short of 20 min is not due');
  assert.deepEqual(defaultsDue(listItems(), dueAt), [{ id: question.id, dueAt }], 'due at 20 min (spec 6)');
});
