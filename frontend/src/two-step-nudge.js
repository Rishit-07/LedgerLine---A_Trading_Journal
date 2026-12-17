import {sawLegacyTwoStepWelcome} from './two-step-welcome-state.js';

export const TWO_STEP_WELCOME_SETTLED = 'ledgerline:two-step-welcome-settled';

export function nudgeTwoStep(page, {uid, request, signal, pending}) {
  if (!request || pending !== true || sawLegacyTwoStepWelcome(uid) || signal?.aborted) return;
  page.dataset.twoStepWelcomePending = '';
  let openCard, claimed = false, showing = false, busy = false, finished = false;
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
    if (finished || busy || showing || !canShow()) return;
    busy = true;
    try {
      openCard ??= (await import('./two-step-welcome-card.js')).openTwoStepWelcome;
      if (finished || !canShow()) return;
      if (!claimed) {
        const result = await request('/api/two-step-welcome', 'POST', {});
        if (result?.show !== true) { finish(); return; }
        claimed = true;
      }
      if (finished || !canShow()) return;
      showing = true;
      if (!openCard({signal,onClose:finish})) finish();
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
