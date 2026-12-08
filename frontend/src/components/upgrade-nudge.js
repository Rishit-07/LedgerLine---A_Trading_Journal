import './upgrade-nudge.css';

// The notification shown when a plan limit stops something. It is not a pop-up wall: it slides in, does not take focus
// or block the page, and can be dismissed. The words come from the server, which knows the real limit and when it resets.
// Mentor accounts get a notice only, because there is no higher plan to offer.
const shown = new Map();
const COOLDOWN_MS = 5 * 60_000;

export function limitHeadline(reason, plan) {
  if (reason === 'tokens') return 'Your AI tokens are used up';
  if (reason === 'plan') return 'This is part of Pro';
  return plan === 'free' ? 'You have used your free allowance' : 'You have reached your plan limit';
}

export function upgradeTarget(plan) {
  if (plan === 'mentor') return null;
  return plan === 'pro' ? { label: 'See Mentor', href: '/subscriptions?from=limit&plan=mentor' } : { label: 'See Pro', href: '/subscriptions?from=limit' };
}

export function showUpgradeNudge({ reason, plan = 'free', message }) {
  if (typeof document === 'undefined' || !message) return null;
  const key = reason + ':' + plan;
  if (Date.now() - (shown.get(key) ?? 0) < COOLDOWN_MS) return null;
  shown.set(key, Date.now());
  document.querySelector('dialog.upgrade-nudge')?.remove();

  // A real dialog: centred over a dimmed page, focus stays inside it, Escape closes it.
  const card = document.createElement('dialog');
  card.className = 'upgrade-nudge';
  card.setAttribute('aria-labelledby', 'un-title');

  const chip = document.createElement('span');
  chip.className = 'un-chip';
  chip.textContent = plan === 'pro' ? 'Mentor' : 'Pro';
  const title = document.createElement('h2');
  title.id = 'un-title';
  title.textContent = limitHeadline(reason, plan);
  const body = document.createElement('p');
  body.textContent = message;

  const actions = document.createElement('div');
  actions.className = 'un-actions';
  const target = upgradeTarget(plan);
  const later = document.createElement('button');
  later.type = 'button'; later.className = 'btn btn-secondary';
  later.textContent = target ? 'Cancel' : 'Got it';
  actions.append(later);
  if (target) {
    const go = document.createElement('a');
    go.className = 'btn btn-primary'; go.href = target.href; go.textContent = target.label;
    actions.append(go);
  }

  card.append(chip, title, body, actions);
  document.body.append(card);
  later.onclick = () => card.close();
  card.addEventListener('click', event => { if (event.target === card) card.close(); });
  card.addEventListener('close', () => card.remove(), { once: true });
  card.tabIndex = -1;
  card.showModal();
  card.focus({ preventScroll: true });
  return card;
}
