// User-entered net cash is distinct from the broker's imported fields.
export function cashFields(initial) {
  const fields=document.createElement('fieldset');
  fields.className='trade-manual-cash';
  fields.innerHTML=`<legend>Cash P&L (optional)</legend>
    <label>Net P&L after fees<input name="cashAmount" type="number" step="any" max="999999999999" min="-999999999999" inputmode="decimal"></label>
    <label>Currency<select name="cashCurrency"><option value="">Choose currency</option></select></label>
    <small>Enter the actual amount, with a minus sign for a loss. It is not converted from R.</small>`;
  const currency=fields.querySelector('select');
  for(const code of Intl.supportedValuesOf('currency')) currency.add(new Option(code,code));
  if(initial){fields.querySelector('input').value=initial.amount;currency.value=initial.currency;}
  return fields;
}

export function readManualCash(form) {
  const input=form.elements.cashAmount;
  const currency=form.elements.cashCurrency?.value;
  if(!input || input.value==='') return null;
  const amount=input.valueAsNumber;
  if(!Number.isFinite(amount)||!currency)throw Error('Enter a valid cash amount and choose its currency.');
  return {amount,currency};
}

export function openManualTradeCash(page, trade, request, refresh) {
  const dialog=document.createElement('dialog');
  dialog.className='n-out dash-dialog close-trade-dialog';
  dialog.setAttribute('aria-label','Edit cash P&L');
  dialog.innerHTML=`<h2>Edit cash P&L</h2><form>
    <p role="status"></p><div><button type="button" class="btn btn-secondary">Cancel</button>
    <button type="submit" class="btn btn-primary">Save</button></div></form>`;
  const form=dialog.querySelector('form'),status=form.querySelector('[role=status]');
  form.prepend(cashFields(trade.manualCash));
  if(trade.manualCash && trade.result != null) form.prepend(Object.assign(document.createElement('small'),{textContent:'Clear the amount to remove the manually recorded cash value.'}));
  const save=form.querySelector('[type=submit]');
  form.querySelector('[type=button]').onclick=()=>dialog.close();
  form.onsubmit=async e=>{
    e.preventDefault();if(save.disabled)return; save.disabled=true;
    try{
      const manualCash=readManualCash(form);
      await request('/api/workspace?page=history','POST',{action:'cash',tradeId:trade.id,manualCash});
    }catch(error){status.textContent=error.message;save.disabled=false;return;}
    dialog.close();
    try{await refresh();}catch{location.reload();}
  };
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  page.append(dialog);dialog.showModal();
}
