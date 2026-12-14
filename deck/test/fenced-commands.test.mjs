/**
 * S8 of fewest-user-steps (spec 8; architecture §5 L9, §6 A8, A9): a command the user is handed can be
 * copied whole into a named shell. A wizard stage's body keeps its commands in fenced blocks tagged with
 * their shell; a Human step, being one line, holds its command as a code span after a shell word. Questions
 * and chat replies are not checked (A9). Every store test takes its own store (`tempDeck`).
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { tempDeck } from '../testUtils.mjs';
import { unfencedGaps } from '../walkthrough-shape.mjs';

const { RunRefusal, withHumanStep } = await import('../runs.mjs');
const { DeckRefusal, listItems, postItem } = await import('../store.mjs');

const FENCE = '```';
const SLUG = 'a-feature';

// The user's own Neon stage (itm_0bfcf27836de), the shape a command stage takes.
const NEON = [
  '**Step 4 of 7: copy the data to Neon**',
  '',
  `${FENCE}powershell`,
  'cd D:\\work\\linn-neon',
  '.\\scripts\\neon-copy.ps1 -Direction ToNeon -Branch main',
  FENCE,
  '',
  '- It prints `from:` and `to:`, then asks you to confirm. Type `main` and press Enter.',
  'It worked when its last lines say `0 tables differ`. Reply with its last few lines.',
].join('\n');

/** A wizard stage: a walkthrough with no `slice`, posted by the pilot. */
const aStage = (body) => ({ kind: 'walkthrough', title: 'Stage 2/3 - set the CI secret', body, author: 'pilot' });

test('a bare command line in a wizard body is one gap naming its line', () => {
  assert.deepEqual(unfencedGaps('Open a terminal in the repo.\ngh secret set X'), [
    'line 2 is a command outside a fenced block (`gh`): fence it, its shell as the info string',
  ]);
});

test('the same command inside a shell-tagged fence is no gap', () => {
  assert.deepEqual(unfencedGaps(`Open a terminal in the repo.\n${FENCE}powershell\ngh secret set X\n${FENCE}`), []);
  assert.deepEqual(unfencedGaps(NEON), [], "the user's Neon stage passes");
});

test('a numbered or bulleted bare command is still a command', () => {
  assert.deepEqual(unfencedGaps('1. gh secret set X\n- git push'), [
    'line 1 is a command outside a fenced block (`gh`): fence it, its shell as the info string',
    'line 2 is a command outside a fenced block (`git`): fence it, its shell as the info string',
  ]);
});

test('prose naming a command, and a code span in prose, are no gap', () => {
  assert.deepEqual(unfencedGaps('Set the theme in the dashboard.\nThen `gh secret list` shows the name.'), []);
  assert.deepEqual(unfencedGaps(''), []);
});

test('a fence with no info string is a gap naming the fence line', () => {
  assert.deepEqual(unfencedGaps(`Run this:\n\n${FENCE}\ngh secret set X\n${FENCE}`), [
    'line 3 opens a fence naming no shell: write its shell after the backticks, as ```powershell',
  ]);
  assert.deepEqual(unfencedGaps(`~~~\ngh secret set X\n~~~`), [
    'line 1 opens a fence naming no shell: write its shell after the backticks, as ```powershell',
  ], 'a tilde fence too');
});

test('a line inside a fence is never read as prose, and an unclosed fence runs to the end', () => {
  assert.deepEqual(unfencedGaps(`${FENCE}bash\ngit push\n${FENCE}\ngit pull`), [
    'line 4 is a command outside a fenced block (`git`): fence it, its shell as the info string',
  ]);
  assert.deepEqual(unfencedGaps(`${FENCE}bash\ngit push`), []);
});

test('a wizard stage with a bare command is refused and stores nothing; fenced, it posts', (t) => {
  tempDeck(t);
  assert.throws(
    () => postItem(aStage('Set the secret:\ngh secret set X\nReply done.')),
    (error) =>
      error instanceof DeckRefusal &&
      error.message === 'line 2 is a command outside a fenced block (`gh`): fence it, its shell as the info string',
  );
  assert.deepEqual(listItems(), []);
  assert.equal(postItem(aStage(NEON)).body, NEON);
});

test('a question with a bare command line is not checked (A9)', (t) => {
  tempDeck(t);
  const body = 'git push was refused by the hook; retry or skip?';
  assert.equal(postItem({ kind: 'question', title: 'Push refused', body, author: 'pilot' }).body, body);
});

test('each shell a Human step may name keeps its spanned command', () => {
  for (const shell of ['pwsh', 'cmd', 'WSL', 'sh', 'bash']) {
    const text = `In ${shell}: \`git push\``;
    assert.deepEqual(withHumanStep({ slug: SLUG }, [], text).humanSteps, [{ text }], text);
  }
});

test('a command after a shell word but outside a span is refused', () => {
  assert.throws(
    () => withHumanStep({ slug: SLUG }, [], 'In PowerShell: gh secret set X'),
    (error) =>
      error instanceof RunRefusal &&
      error.message === 'step is a command outside a code span (`gh`): write it as In PowerShell: `…`',
  );
});

test('a Human step whose command is a span after its shell is kept', () => {
  for (const text of ['In PowerShell: `gh secret set X`', 'In Git Bash, run `git push` once', 'Rotate the old key in Vercel']) {
    assert.deepEqual(withHumanStep({ slug: SLUG }, [], text).humanSteps, [{ text }]);
  }
});

test('a bare Human step command is refused, naming the command word', () => {
  assert.throws(
    () => withHumanStep({ slug: SLUG }, [], 'gh secret set X'),
    (error) =>
      error instanceof RunRefusal &&
      error.message === 'step is a command outside a code span (`gh`): write it as In PowerShell: `…`',
  );
});

test('a bare command after an imperative Run is refused; spanned after its shell, kept', () => {
  for (const text of ['Run node scripts/gcp/13-backup-alert.ps1', 'Then run git push', 'Then, run git push', 'Run\tnode x', 'In PowerShell, run node x']) {
    assert.throws(
      () => withHumanStep({ slug: SLUG }, [], text),
      (error) => error instanceof RunRefusal && /^step is a command outside a code span \(`(node|git)`\)/.test(error.message),
      text,
    );
  }
  const text = 'In PowerShell: `node x`';
  assert.deepEqual(withHumanStep({ slug: SLUG }, [], text).humanSteps, [{ text }]);
  assert.deepEqual(withHumanStep({ slug: SLUG }, [], 'Run the backup alert once').humanSteps, [{ text: 'Run the backup alert once' }], 'prose after Run');
  assert.deepEqual(withHumanStep({ slug: SLUG }, [], 'Open it, then run node x').humanSteps, [{ text: 'Open it, then run node x' }], 'run mid-line is prose');
  assert.deepEqual(unfencedGaps('Set the secret:\nRun gh secret set X'), [
    'line 2 is a command outside a fenced block (`gh`): fence it, its shell as the info string',
  ], 'a wizard body reads the same lead');
});

test('a spanned Human step command with no shell word is refused', () => {
  for (const text of ['`gh secret set X`', 'Run `gh secret set X` once', 'In the shell: `gh secret set X`']) {
    assert.throws(
      () => withHumanStep({ slug: SLUG }, [], text),
      (error) =>
        error instanceof RunRefusal && error.message === 'step names no shell for `gh`: write it as In PowerShell: `…`',
      text,
    );
  }
});

test('a shell word inside the span does not name the shell', () => {
  assert.throws(() => withHumanStep({ slug: SLUG }, [], 'Run `bash setup.sh` once'), RunRefusal);
});

test('a strike alone is not read as a step', () => {
  const kept = [{ text: 'Rotate the old key' }];
  assert.deepEqual(withHumanStep({ slug: SLUG }, kept, undefined, { step: 1, why: 'done by the pilot' }).humanSteps, [
    { text: 'Rotate the old key', struck: 'done by the pilot' },
  ]);
});
