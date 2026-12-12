import {planPromptMascot} from './features/billing/plan-prompt-mascot.js';
import './features/billing/plan-prompt.css';
import './two-step-welcome-card.css';

export function openTwoStepWelcome({signal,onClose} = {}) {
  if (signal?.aborted || document.querySelector('dialog[open]')) return false;
  const dialog = document.createElement('dialog');
  dialog.className = 'plan-prompt two-step-welcome';
  dialog.setAttribute('aria-labelledby','two-step-welcome-title');
  dialog.setAttribute('aria-describedby','two-step-welcome-detail');
  dialog.innerHTML = `<article class="plan-prompt-paper">
    <header class="plan-prompt-mast">
      <span class="plan-prompt-brand"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s7-3 7-9V5l-7-3-7 3v8c0 6 7 9 7 9Z"/><path d="m9 12 2 2 4-4"/></svg>Ledgerline</span>
      <button type="button" class="plan-prompt-close" aria-label="Close"><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m5 5 10 10m0-10L5 15"/></svg></button>
    </header>
    <div class="plan-prompt-hero"><div><p class="plan-prompt-meta">Account security</p><h2 id="two-step-welcome-title">Put a second lock on your journal.</h2></div></div>
    <p class="plan-prompt-details" id="two-step-welcome-detail">Turn on two-step sign-in to add a 6-digit authenticator code when you sign in.</p>
    <p class="plan-prompt-quote"><strong>Ledger:</strong> I’m security. The sunglasses are mostly for show.</p>
    <p class="plan-prompt-note">Skipping this? You can turn it on any time from Settings.</p>
    <footer class="plan-prompt-actions">
      <button type="button" class="btn btn-ghost" autofocus>Not now</button>
      <a class="btn btn-primary" href="/settings#security">Set up two-step</a>
    </footer>
  </article>`;
  dialog.querySelector('.plan-prompt-hero').append(planPromptMascot('free'));
  for (const element of dialog.querySelectorAll('button,a')) element.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  const previous = document.activeElement;
  const abort = () => { if (dialog.open) dialog.close(); };
  dialog.addEventListener('close', () => {
    signal?.removeEventListener('abort',abort);
    dialog.remove();
    if (!signal?.aborted) previous?.focus?.({preventScroll:true});
    onClose?.();
  },{once:true});
  signal?.addEventListener('abort',abort,{once:true});
  document.body.append(dialog);
  dialog.showModal();
  return true;
}
