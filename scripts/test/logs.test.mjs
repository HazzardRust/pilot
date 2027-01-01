/** system-reminders spec 8, A5: only a user at a terminal sets the log command a check may run. All temp dirs. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { logsMain } from '../logs.mjs';
import { aRepo, aTemp } from './bypass-fixture.mjs';

const COMMAND = 'fly logs --no-tail';
const USER = { isTTY: true, env: {} };

const setUp = (t) => {
  const home = aTemp(t, 'pilot-logs-home-');
  const repo = aRepo(t);
  const file = path.join(home, '.claude', 'pilot', 'logs.json');
  const run = (argv, who = USER, cwd = repo) => {
    const said = { out: '', err: '' };
    const code = logsMain(argv, { cwd, home, ...who, out: (text) => (said.out += text), err: (text) => (said.err += text) });
    return { code, ...said };
  };
  return { repo, file, run };
};

test('only the user sets the log command', (t) => {
  const { file, run } = setUp(t);
  for (const who of [{ isTTY: false, env: {} }, { isTTY: true, env: { CLAUDECODE: '1' } }, { isTTY: true, env: { CLAUDECODE: '' } }]) {
    assert.equal(run(['set', COMMAND], who).code, 2);
    assert.equal(fs.existsSync(file), false, 'nothing is written');
  }
  assert.deepEqual([run([]).code, run([]).out], [1, ''], 'unset prints no command');
  assert.equal(run(['set', COMMAND]).code, 0);
  const agent = { isTTY: false, env: { CLAUDECODE: '1' } };
  assert.deepEqual([run([], agent).code, run([], agent).out], [0, `${COMMAND}\n`], 'an agent reads it');
  const before = fs.readFileSync(file, 'utf8');
  assert.equal(run(['set', 'rm -rf /'], agent).code, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'nor changes one that is set');
});

test('the log command is one repository\'s, wherever in it one stands', (t) => {
  const { repo, run } = setUp(t);
  run(['set', COMMAND]);
  assert.equal(run([], USER, path.join(repo, 'sub', 'deeper')).out, `${COMMAND}\n`);
  assert.equal(run([], USER, aRepo(t)).code, 1);
  assert.equal(run([], USER, aTemp(t, 'pilot-logs-plain-')).code, 1, 'outside a repository');
  assert.equal(run(['clear']).code, 0);
  assert.equal(run([]).code, 1);
});

test('a malformed call or file writes nothing', (t) => {
  const { file, run } = setUp(t);
  for (const argv of [['set'], ['set', ' '], ['set', 'a\nb'], ['set', 'fly', 'logs'], ['clear', 'x'], ['get']]) assert.equal(run(argv).code, 2, argv.join(' '));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{ not json');
  assert.equal(run([]).code, 1);
  assert.equal(run(['set', COMMAND]).code, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ not json');
});
