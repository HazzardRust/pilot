import { messagesOf } from './items.mjs';

/**
 * Whether the reply at `index` has been answered by its owner kind (lost-reply-recovered, ADR 0041 L7):
 * it was handed over, and a later message on the thread is the pilot-side post of `kind`, stamped after
 * the hand-off. A message about something else still counts (A1). Its own module because `items.mjs`
 * sits at the 800-line bar.
 */
export function answeredBy(item, index, kind) {
  const messages = messagesOf(item);
  const handedAt = Date.parse(messages[index]?.deliveredAt);
  if (Number.isNaN(handedAt)) return false;
  return messages.slice(index + 1).some((message) => message?.from === 'pilot' && message.author === kind && Date.parse(message.repliedAt) > handedAt);
}
