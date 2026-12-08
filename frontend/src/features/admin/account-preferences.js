// Personal shortcuts only; never store permissions or allow arbitrary destinations.
export const ADMIN_SHORTCUTS = [
  ['/admin', 'Console home'],
  ['/admin/tickets', 'Support tickets'],
  ['/admin/chat', 'Message reports'],
  ['/admin/mentors', 'Mentor verification'],
  ['/admin/audit', 'Audit log'],
  ['/admin/analytics', 'Site analytics'],
];

const key = (uid) => 'ledgerline-admin-shortcut:' + uid;

export function adminShortcut(uid, storage) {
  try {
    const saved = (storage ?? window.localStorage).getItem(key(uid));
    return ADMIN_SHORTCUTS.find(([href]) => href === saved) ?? ADMIN_SHORTCUTS[0];
  } catch { return ADMIN_SHORTCUTS[0]; }
}

export function setAdminShortcut(uid, href, storage) {
  if (!uid || !ADMIN_SHORTCUTS.some(([path]) => path === href)) return false;
  try {
    (storage ?? window.localStorage).setItem(key(uid), href);
    return true;
  } catch { return false; }
}

export function paintAdminShortcut(page, uid, path) {
  const link = page.querySelector('[data-admin-shortcut]');
  if (!link) return;
  const [href, label] = adminShortcut(uid);
  link.href = href;
  link.textContent = label;
  link.hidden = href === '/admin' || href === path;
}
