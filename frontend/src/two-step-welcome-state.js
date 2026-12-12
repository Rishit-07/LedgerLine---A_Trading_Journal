const key = uid => 'ledgerline:two-step-welcome:' + uid;

// Only a response confirming this browser actually created the account can queue this card.
export function rememberNewAccount(uid, account, storage) {
  if (!uid || account?.newlyCreated !== true || account?.admin !== false) return;
  try { storage ??= globalThis.localStorage; if (storage.getItem(key(uid)) === null) storage.setItem(key(uid), 'pending'); } catch {}
}
export function hasTwoStepWelcome(uid, storage) {
  try { storage ??= globalThis.localStorage; return Boolean(uid) && storage.getItem(key(uid)) === 'pending'; } catch { return false; }
}
export function claimTwoStepWelcome(uid, storage) {
  if (!hasTwoStepWelcome(uid, storage)) return false;
  try { (storage ?? globalThis.localStorage).setItem(key(uid), 'seen'); return true; } catch { return false; }
}
