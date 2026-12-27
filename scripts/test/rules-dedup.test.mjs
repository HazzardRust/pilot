/**
 * crew-voice-rules S12 (spec 9, 10; L1, L9, L16): reading a React component loads the
 * typescript/, react/ and web/ rules together, so each rule is said once among them and
 * the three together stay under 10k tokens. A rule that two co-loaded files both state is
 * a rule paid for twice on every .tsx read.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { measureRules } from '../measure-rules.mjs';

test('a .tsx read is at most 10k tokens', () => {
  const { trigger } = measureRules();
  assert.deepEqual(trigger['.tsx'].dirs, ['react', 'typescript', 'web']);
  assert.ok(trigger['.tsx'].tokens <= 10000, `a .tsx read loads ${trigger['.tsx'].tokens} tokens of rules`);
  // S9's figures: the dedup trims the React and web layers, never the base past what it was.
  assert.ok(trigger['.ts'].tokens <= 1837, `a .ts read loads ${trigger['.ts'].tokens} tokens`);
  assert.ok(trigger['.js'].tokens <= 1837, `a .js read loads ${trigger['.js'].tokens} tokens`);
});
