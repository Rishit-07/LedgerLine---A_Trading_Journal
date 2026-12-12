export function bindPublicAccount(page, { defer = false } = {}) {
  const links = [...page.querySelectorAll('[data-public-account]')].map((link) => {
    const label = link.querySelector('[data-account-label]') ?? link;
    return { link, label, guestText: label.textContent.trim(), guestHref: link.getAttribute('href') };
  });
  const check = () => void import('../firebase-session.js').then(({ auth }) => {
    auth.onIdTokenChanged((user) => {
      if (!page.isConnected) return;
      const signedIn = user?.emailVerified === true;
      for (const { link, label, guestText, guestHref } of links) {
        link.href = signedIn ? link.dataset.accountPath ?? '/dashboard' : guestHref;
        label.textContent = signedIn ? link.dataset.publicAccount : guestText;
      }
      for (const item of page.querySelectorAll('[data-guest-only]')) item.hidden = signedIn;
    });
  }).catch(() => { /* Leave the working guest links in place. */ });
  if (!defer) { check(); return; }
  // The existing links still work before this optional account-aware label.
  // /auth picks up a returning session even if it is the first thing clicked.
  const pending = new AbortController();
  const start = () => { pending.abort(); check(); };
  for (const name of ['pointerdown', 'keydown', 'scroll']) {
    window.addEventListener(name, start, { passive: true, signal: pending.signal });
  }
}
