export const CHAT_REACTIONS = [
  ['❤️','Love'], ['😂','Laugh'], ['😮','Surprised'],
  ['😢','Sad'], ['🔥','Fire'], ['👍','Like'],
];

const order = new Map(CHAT_REACTIONS.map(([emoji,label],i) => [emoji,{label,i}]));

export function orderedReactions(reactions = []) {
  return reactions.filter(row => order.has(row.emoji) && Number.isInteger(row.count) && row.count > 0)
    .sort((a,b) => order.get(a.emoji).i - order.get(b.emoji).i);
}

export const reactionLabel = emoji => order.get(emoji)?.label ?? 'Emoji';
// Explicit set/remove requests are idempotent if the response is lost.
export const nextReaction = (reactions, emoji) => reactions?.some(r=>r.mine&&r.emoji===emoji) ? null : emoji;
