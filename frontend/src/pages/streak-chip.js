import './streak-chip.css';
export const streakChip = '<a class="btn btn-secondary workspace-streak" href="/streak" data-workspace-streak data-search-label="Streak" aria-label="Journal streak"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M13 2c2 6 6 8 6 13a7 7 0 1 1-14 0c0-3 2-5 4-7 0 3 1 4 2 4 1-3 3-6 2-10Z"/></svg><span data-streak-count>Streak</span><span class="nav-pin" data-social-pin aria-hidden="true" hidden></span></a>';

export function paintStreakChip(page,current) {
  const badge=page.querySelector('[data-workspace-streak]');
  if(!badge || !Number.isInteger(current))return;
  badge.querySelector('[data-streak-count]').textContent=String(current);
  badge.dataset.streakDays=String(current);
  paintStreakLabel(badge);
}

function paintStreakLabel(badge){
  const count=Number(badge.dataset.pendingStreak);
  const label=badge.dataset.streakDays!=null ? badge.dataset.streakDays+' day journal streak' : 'Journal streak';
  badge.setAttribute('aria-label',label+(count>0?', '+count+' awaiting your response':''));
}

export function paintStreakPending(page,pending){
  const badge=page.querySelector('[data-workspace-streak]'),pin=badge?.querySelector('[data-social-pin]');
  if(!pin)return;
  const count=Number.isFinite(pending)&&pending>0?Math.min(pending,99):0;
  pin.textContent=count?String(count):'';
  pin.hidden=!count;
  badge.dataset.pendingStreak=String(count);
  paintStreakLabel(badge);
}
