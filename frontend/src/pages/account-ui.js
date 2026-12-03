import { node } from './workspace-ui.js';

const icons = {
  edit: 'M13.5 6.5l4 4M5 19l4-.8L20 7l-4-4L5 14z',
  image: 'M4 5h16v14H4z M4 16l5-4 4 4 3-3 4 4 M9 9h.01',
  portfolio: 'M4 8h16v11H4z M9 8V5h6v3 M4 13h16',
  share: 'M12 15V4 M8 8l4-4 4 4 M5 12v7h14v-7',
  settings: 'M5 7h14M5 12h14M5 17h14M9 5v4M15 10v4M10 15v4',
  security: 'M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z M8 12l3 3 5-6',
  device: 'M3 5h18v11H3z M8 20h8 M12 16v4',
  payment: 'M3 6h18v12H3z M3 10h18 M7 14h4',
  signout: 'M10 5H5v14h5m3-7h7m-3-3 3 3-3 3',
  link: 'M10 13a3 3 0 0 0 4 0l3-3a3 3 0 1 0-4-4l-1 1 M14 11a3 3 0 0 0-4 0l-3 3a3 3 0 1 0 4 4l1-1',
  theme: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5L19 19 M19 5l-1.5 1.5 M6.5 17.5L5 19',
  download: 'M12 4v10 M8 11l4 4 4-4 M4 17v3h16v-3',
  close: 'M6 6l12 12M18 6 6 18',
  chevron: 'm9 6 6 6-6 6',
};

export const accountIcon = name => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${icons[name]}"/></svg>`;

// These are static navigation/action descriptions. Live account data is rendered with textContent.
export function accountAction({ title, detail, icon, href, attrs = '', danger = false }) {
  const tag = href ? 'a' : 'button';
  const edge = href ? `href="${href}"` : 'type="button"';
  return `<${tag} class="btn account-action-row${danger ? ' account-action-danger' : ''}" ${edge} ${attrs}>
    <span class="account-action-icon">${accountIcon(icon)}</span>
    <span class="account-action-copy"><strong>${title}</strong><small>${detail}</small></span>
    <span class="account-action-edge">${accountIcon('chevron')}</span>
  </${tag}>`;
}

export function accountInitials(name) {
  return String(name ?? '').trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('').toLocaleUpperCase() || 'L';
}

export function accountAvatarMarkup(extra = '') {
  return `<span class="account-preview-avatar" aria-hidden="true"><span data-account-initials></span><img data-account-photo ${extra} alt="" referrerpolicy="no-referrer" hidden></span>`;
}

export function accountTags(host, labels) {
  host.replaceChildren(...labels.map(label=>node('span', label)));
}

// Route shortcuts use the existing authenticated workspace sign-out handler, not a second mutation.
export function bindAccountSignOut(page) {
  const control = page.querySelector('[data-dash-account] [data-sign-out]');
  if (!control) return;
  for (const proxy of page.querySelectorAll('[data-account-signout]')) {
    if (proxy.dataset.ready !== undefined) continue;
    proxy.dataset.ready = '';
    proxy.addEventListener('click', () => {
      if (!control.disabled) control.click();
      proxy.disabled = control.disabled;
    });
    new MutationObserver(() => { proxy.disabled = control.disabled; }).observe(control, {
      attributes: true, attributeFilter: ['disabled'],
    });
  }
}

/** Small entry cue for these account layouts. Do not replay on a data repaint. */
export function animateAccountEntry(elements, { distance = 7, delay = .035 } = {}) {
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  if (preference.matches) return;
  const targets = Array.from(elements).filter(Boolean);
  void import('motion').then(({ animate }) => {
    if (preference.matches) return;
    targets.forEach((target, index) => {
      if (!target.isConnected || (target.closest('dialog') && !target.closest('dialog').open)) return;
      animate(target, { opacity: [.8, 1], transform: [`translateY(${distance}px)`, 'translateY(0px)'] },
        { duration: .24, delay: index * delay, ease: [.2, .7, .2, 1] });
    });
  }).catch(() => { /* Entry animation is optional. */ });
}
