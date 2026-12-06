import { cashFields, readManualCash } from './manual-trade-cash.js';
import { screenshotPicker, screenshotData } from '../components/trade-screenshots.js';

export function openCloseTrade(page, trade, request, refresh) {
  const dialog = document.createElement('dialog');
  dialog.className = 'n-out dash-dialog close-trade-dialog';
  dialog.setAttribute('aria-label','Close trade');
  dialog.innerHTML = `<h2>Close trade</h2><p data-position></p>
    <form><label>Realized result in R<input name="result" type="number" min="-10000" max="10000" step="0.0001"></label>
      <small>Record cash P&L or R, or both. One R is the amount you originally risked.</small>
      <label>Exit price (optional)<input name="exit" type="number" min="0.00000001" max="999999999999" step="any"></label>
      <p role="status"></p><div><button class="btn btn-secondary" type="button">Cancel</button>
      <button class="btn btn-primary" type="submit">Close trade</button></div></form>`;
  dialog.querySelector('[data-position]').textContent = trade.symbol + ' · This records the exit in your journal.';
  const form = dialog.querySelector('form');
  const submit = form.querySelector('[type=submit]');
  const after = screenshotPicker('after');
  form.querySelector('[role=status]').before(cashFields(),after);
  form.querySelector('[type=button]').onclick = () => dialog.close();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const manualCash=readManualCash(form);
      const result=form.elements.result.value===''?null:form.elements.result.valueAsNumber;
      if (result===null && !manualCash) throw Error('Enter cash P&L or an R result.');
      await request('/api/workspace?page=history','POST',{action:'close',tradeId:trade.id,manualCash,
        result, exit:form.elements.exit.value ? form.elements.exit.valueAsNumber : null,
        afterScreenshot:await screenshotData(after.querySelector('input').files[0])});
    } catch (error) {
      form.querySelector('[role=status]').textContent = error.message;
      submit.disabled = false;
      return;
    }
    dialog.close();
    try { await refresh(); } catch { location.reload(); }
  };
  page.append(dialog);
  dialog.showModal();
}
