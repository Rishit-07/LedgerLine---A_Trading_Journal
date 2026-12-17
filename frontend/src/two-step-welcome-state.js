// Don't show the card again in a browser that saw the pre-account-backed version.
export function sawLegacyTwoStepWelcome(uid, storage) {
  try { return Boolean(uid) && (storage ?? globalThis.localStorage).getItem('ledgerline:two-step-welcome:' + uid) === 'seen'; }
  catch { return false; }
}
