/**
 * Transcript rows for the compaction tests (compaction-trial S1), each a row a real session wrote (Claude Code 2.1.358,
 * a scratch pilot compacted through the mod), cut to the fields a reader could look at. Under `test/lib/`, which the
 * test glob leaves out.
 */
import fs from 'node:fs';
import path from 'node:path';

export const SESSION = '3cab93a1-875a-4fce-8a23-a5ac6d2368cc';

let calls = 0;

/** A compaction; `trigger` is `manual` for one asked for, the mod's too, and `auto` for Claude Code's own. */
export const boundary = (trigger = 'manual', at = '2026-12-30T17:08:12.770Z') => ({
  parentUuid: null, isSidechain: false, type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', isMeta: false, timestamp: at,
  level: 'info', compactMetadata: { trigger, preTokens: 106843, durationMs: 17307, postTokens: 7071 }, sessionId: SESSION,
});

/** What the session a `/clear` started says of the one it ended. */
export const clearedFrom = (id, session) => ({ type: 'derived-from', v: 1, sessionId: session, sessions: [{ type: 'claude_code_session', id, via: 'clear' }] });

/** One main-thread model call sent `size` tokens; `file` makes it a Read of that path. */
export const call = (size, { at = '2026-12-30T17:07:26.547Z', file, model = 'claude-opus-5-6', output = 86, ...over } = {}) => ({
  isSidechain: false, type: 'assistant', timestamp: at, sessionId: SESSION, ...over,
  message: {
    model, id: `msg_${calls += 1}`, type: 'message', role: 'assistant',
    content: file ? [{ type: 'tool_use', id: `toolu_${calls}`, name: 'Read', input: { file_path: file } }] : [{ type: 'text', text: 'ok' }],
    usage: { input_tokens: 2, cache_creation_input_tokens: 422, cache_read_input_tokens: size - 424, output_tokens: output, cache_creation: { ephemeral_1h_input_tokens: 422, ephemeral_5m_input_tokens: 0 } },
  },
});

/** The rows as `<dir>/<session>.jsonl`; answers its path. */
export function writeSession(dir, rows, session = SESSION) {
  const file = path.join(dir, `${session}.jsonl`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
  return file;
}
