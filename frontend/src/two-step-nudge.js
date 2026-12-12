import {claimTwoStepWelcome,hasTwoStepWelcome} from './two-step-welcome-state.js';

export const TWO_STEP_WELCOME_SETTLED = 'ledgerline:two-step-welcome-settled';

export function nudgeTwoStep(page, {uid, request, signal}) {
  if (!request || !hasTwoStepWelcome(uid) || signal?.aborted) return;
  page.dataset.twoStepWelcomePending = '';
  let checked = false, status, busy = false, finished = false;
  const selector = 'dialog[open],.ll-pg,.dashboard-tour,[data-claiming-dashboard-tour],.ck.is-open,[data-trade-import-overlay]';
  const canShow = () => page.isConnected && !signal?.aborted && location.pathname === '/dashboard' &&
    !document.hidden && !document.documentElement.hasAttribute('data-page-loading') && !document.querySelector(selector) &&
    !document.activeElement?.matches('input,textarea,select,[contenteditable="true"]');
  const observer = new MutationObserver(() => { void attempt(); });
  const changed = () => queueMicrotask(attempt);
  const finish = () => {
    if (finished) return;
    finished = true;
    observer.disconnect();
    document.removeEventListener('focusout', changed);
    document.removeEventListener('visibilitychange', changed);
    signal?.removeEventListener('abort', finish);
    delete page.dataset.twoStepWelcomePending;
    if (!signal?.aborted) document.dispatchEvent(new Event(TWO_STEP_WELCOME_SETTLED));
  };
  async function attempt() {
    if (finished || busy || !canShow()) return;
    if (!hasTwoStepWelcome(uid)) { finish(); return; }
    busy = true;
    try {
      if (!checked) {
        status = await request('/api/mfa/status', 'GET');
        checked = true;
      }
      if (finished || !canShow()) return;
      if (status?.available !== true || status.enabled !== false) {
        claimTwoStepWelcome(uid);
        finish();
        return;
      }
      const {openTwoStepWelcome} = await import('./two-step-welcome-card.js');
      const show = () => {
        if (finished || !canShow()) return;
        if (!claimTwoStepWelcome(uid)) { finish(); return; }
        if (!openTwoStepWelcome({signal,onClose:finish})) finish();
      };
      const lock = 'ledgerline:two-step-welcome:' + uid;
      if (navigator.locks?.request) await navigator.locks.request(lock, show);
      else show();
    } catch { finish(); }
    finally { busy = false; }
  }
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,
    attributeFilter:['open','data-page-loading','data-claiming-dashboard-tour']});
  document.addEventListener('focusout',changed);
  document.addEventListener('visibilitychange',changed);
  signal?.addEventListener('abort',finish,{once:true});
  changed();
}
