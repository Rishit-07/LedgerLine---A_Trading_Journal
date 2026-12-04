import { node, button } from '../../pages/workspace-ui.js';
import { actionIcon } from './general-feed.js';

const reactionSet = [['helpful', 'Helpful'], ['insightful', 'Insightful'], ['well_said', 'Well said'], ['agree', 'Agree']];
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

function control(label, icon, handler) {
  const ctl = button(label, handler);
  ctl.classList.add('general-feed-action');
  if (icon) ctl.prepend(actionIcon(icon));
  return ctl;
}

/** Up/down arrows and a score for a club post or reply. `send` posts the change and re-renders the room. */
export function clubVotes({ item, target, send, disabled }) {
  const box = node('div', '', 'general-votes');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Vote on this ' + target);
  const cast = (value) => async (event) => {
    const ctl = event.currentTarget;
    ctl.disabled = true;
    try { await send({ action: 'vote', target, targetId: item.id, value: item.myVote === value ? 0 : value }); }
    catch (error) { ctl.disabled = false; ctl.title = error?.message || 'Could not save your vote.'; }
  };
  const up = control('', 'up', cast(1)), down = control('', 'down', cast(-1));
  up.setAttribute('aria-label', 'Upvote'); down.setAttribute('aria-label', 'Downvote');
  up.dataset.generalOp = 'up'; down.dataset.generalOp = 'down';
  up.setAttribute('aria-pressed', String(item.myVote === 1)); down.setAttribute('aria-pressed', String(item.myVote === -1));
  const score = node('strong', String(Number(item.score) || 0), 'general-score');
  score.setAttribute('aria-label', 'Score ' + (Number(item.score) || 0));
  if (disabled) up.disabled = down.disabled = true;
  box.append(up, score, down);
  return box;
}

/** The four reactions, each a toggle with a count. */
export function clubReactions({ item, target, send, disabled }) {
  const row = node('div', '', 'general-reactions');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Reactions');
  for (const [key, label] of reactionSet) {
    const mine = (item.myReactions ?? []).includes(key), count = Number(item.reactions?.[key]) || 0;
    const chip = control(label + (count ? ' · ' + count : ''), key, async (event) => {
      const ctl = event.currentTarget;
      ctl.disabled = true;
      try { await send({ action: 'react', target, targetId: item.id, reaction: key, enabled: !mine }); }
      catch (error) { ctl.disabled = false; ctl.title = error?.message || 'Could not save your reaction.'; }
    });
    chip.classList.add('general-reaction');
    chip.setAttribute('aria-pressed', String(mine));
    chip.setAttribute('aria-label', label + ', ' + plural(count, 'person', 'people') + (mine ? ', selected' : ''));
    if (disabled) chip.disabled = true;
    row.append(chip);
  }
  return row;
}
