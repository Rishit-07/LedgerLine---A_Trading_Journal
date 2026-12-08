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
  document.querySelector('.upgrade-nudge')?.remove();

  const card = document.createElement('aside');
  card.className = 'upgrade-nudge';
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');

  const chip = document.createElement('span');
  chip.className = 'un-chip';
  chip.textContent = plan === 'pro' ? 'Mentor' : 'Pro';
  const title = document.createElement('strong');
  title.textContent = limitHeadline(reason, plan);
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'un-close'; close.setAttribute('aria-label', 'Dismiss');
  const head = document.createElement('div');
  head.className = 'un-head';
  head.append(chip, title, close);

  const body = document.createElement('p');
  body.textContent = message;

  const actions = document.createElement('div');
  actions.className = 'un-actions';
  const target = upgradeTarget(plan);
  if (target) {
    const go = document.createElement('a');
    go.className = 'btn btn-primary'; go.href = target.href; go.textContent = target.label;
    actions.append(go);
  }
  const later = document.createElement('button');
  later.type = 'button'; later.className = 'btn btn-secondary';
  later.textContent = target ? 'Not now' : 'Got it';
  actions.append(later);

  card.append(head, body, actions);
  document.body.append(card);
  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('is-in')));

  const dismiss = () => {
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey);
    card.classList.remove('is-in');
    setTimeout(() => card.remove(), 260);
  };
  const onKey = event => { if (event.key === 'Escape') dismiss(); };
  close.onclick = later.onclick = dismiss;
  document.addEventListener('keydown', onKey);
  const timer = setTimeout(dismiss, 30_000);
  return card;
}
