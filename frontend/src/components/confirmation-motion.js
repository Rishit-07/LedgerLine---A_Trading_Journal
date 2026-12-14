import {playHaptic} from '../haptics.js';
import {playUiSound,preparePaymentSound} from '../ui-sounds.js';
import './confirmation-motion.css';
import './payment-success.css';
import './card-surface.css';

export function confirmationCard(kind,caption){
  const mentor=kind==='mentor';
  const card=document.createElement('div');
  card.className='ll-confirm '+(mentor?'ll-credential':'ll-receipt');
  card.setAttribute('role','status');
  card.innerHTML=`<div class="ll-emblem" aria-hidden="true">
    <svg viewBox="0 0 112 112" fill="none">
      <g class="ll-seal"><circle cx="56" cy="56" r="35"/><circle class="ll-rim" cx="56" cy="56" r="29"/><path class="ll-tick" pathLength="1" d="m41 56 10 10 21-23"/></g>
    </svg></div><div class="ll-confirm-copy"><small>Ledgerline</small><strong></strong><span></span></div>`;
  card.querySelector('strong').textContent=mentor?'Mentor verified':'Payment confirmed';
  card.querySelector('.ll-confirm-copy span').textContent=caption;
  return card;
}

export function checkoutCard(){
  const card=document.createElement('div');
  card.className='ll-pay-card ll-card-surface';
  card.setAttribute('aria-hidden','true');
  card.innerHTML='<span>Ledgerline</span><i class="br-chip"></i><strong></strong>';
  return card;
}


const heardPayments = new Set();
function paymentFeedback(paymentId, allowed) {
  if (!paymentId || document.hidden) return;
  const key = 'ledgerline:payment-feedback:' + paymentId;
  try { if (sessionStorage.getItem(key)) return; } catch {}
  if (heardPayments.has(key)) return;
  heardPayments.add(key);
  if (heardPayments.size > 100) heardPayments.delete(heardPayments.values().next().value);
  try { sessionStorage.setItem(key, '1'); } catch {}
  playHaptic('paymentDone');
  void playUiSound('paymentDone',allowed);
}

export function showConfirmation(kind, caption, done = () => {}, {paymentId} = {}) {
  const mentor = kind === 'mentor';
  const title = mentor ? 'Mentor verified' : 'Payment confirmed';
  const dialog = document.createElement('dialog');
  dialog.className = 'll-confirm-dialog ' + (mentor ? 'll-verify-scene' : 'll-paid-scene');
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `
    <div class="ll-success-field" aria-hidden="true"></div>
    <div class="ll-success-stage" aria-hidden="true">
      <div class="ll-orbit"><i></i><i></i><i></i></div>
      <div class="ll-insignia"><i></i><i></i><i></i></div>
      <div class="ll-medallion">
        <svg viewBox="0 0 40 40" fill="none"><path d="m9 20 7 7 15-15" pathLength="1"/></svg>
      </div>
    </div>
    <div class="ll-success-copy"><h2>${title}</h2><p></p></div>
    <button type="button" class="btn btn-primary ll-success-continue" autofocus>Continue <span aria-hidden="true">→</span></button>`;
  dialog.querySelector('p').textContent = caption;
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    dialog.remove();
    done();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  if (kind === 'payment') paymentFeedback(paymentId);
  return dialog;
}

// Keep payment settlement UI separate from the reusable verification scene.
export function showPaymentSuccess({paymentId, summary, viewReceipt, actionLabel = 'View receipt', onDismiss = () => {}}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'll-payment-success';
  dialog.setAttribute('aria-labelledby', 'll-payment-success-title');
  dialog.innerHTML = `<div class="ll-payment-wipe" aria-hidden="true"></div>
    <svg class="ll-payment-waves" viewBox="0 0 540 330" preserveAspectRatio="none" aria-hidden="true"><path fill="#075b3f" d="M0 65Q110-40 270 55T540 40V330H0Z"/><path fill="#086747" d="M0 115Q130 20 300 100T540 78V330H0Z"/><path fill="#087451" d="M0 175Q150 95 310 160T540 138V330H0Z"/></svg>
    <div class="ll-payment-inner"><header><span class="ll-payment-wordmark">LedgerLine</span><small>PAYMENT RECEIVED</small></header>
      <div class="ll-payment-main"><div class="ll-payment-confetti" aria-hidden="true"></div>
        <div class="ll-payment-medal" aria-hidden="true"><svg viewBox="0 0 40 40" fill="none"><path pathLength="1" d="m9 20 7 7 15-15"/></svg></div>
        <div class="ll-payment-copy"><h2 id="ll-payment-success-title">Payment successful</h2><p data-payment-summary></p><p>Your plan is active.</p></div>
      </div>
      <footer><button type="button" autofocus><span data-payment-action></span> <span aria-hidden="true">→</span></button></footer>
    </div>`;
  dialog.querySelector('[data-payment-summary]').textContent = summary;
  dialog.querySelector('[data-payment-action]').textContent = actionLabel;
  const confetti = dialog.querySelector('.ll-payment-confetti');
  const colors = ['#72beff','#8bffc5','#ffc474','#b6acff','#72e2e0'];
  for (let i = 0; i < 22; i++) {
    const bit = document.createElement('i');
    bit.style.setProperty('--x', (i % 2 ? -1 : 1) * (54 + (i * 31) % 125) + 'px');
    bit.style.setProperty('--y', (-28 - (i * 23) % 130) + 'px');
    bit.style.setProperty('--turn', (i % 2 ? -1 : 1) * (110 + i * 13) + 'deg');
    bit.style.setProperty('--delay', (.73 + (i % 6) * .017) + 's');
    bit.style.setProperty('--bit', colors[i % colors.length]);
    confetti.append(bit);
  }
  let receipt = false;
  dialog.querySelector('button').onclick = () => { receipt = true; dialog.close(); };
  dialog.addEventListener('close', () => {
    clearTimeout(feedback);
    dialog.remove();
    if (receipt) viewReceipt();
    else onDismiss();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  preparePaymentSound();
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const feedback = setTimeout(() => { if (dialog.open) paymentFeedback(paymentId,()=>dialog.open); }, reduced ? 0 : 730);
  return dialog;
}
