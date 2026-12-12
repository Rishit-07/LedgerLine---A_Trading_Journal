import {node,button,formatDate} from '../../pages/workspace-ui.js';
import {renderBillingFeedback} from './feedback.js';
import './receipt.css';

const names={pro:'Pro',mentor:'Mentor'};
export const receiptNumber=id=>'LL-'+String(id).padStart(6,'0');
const money=cents=>'$'+(cents/100).toFixed(2);
const stamp=value=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZoneName:'short'}).format(new Date(value));
const period=months=>months===1?'1 month':months+' months';

export function downloadReceipt(request,payment,onError){
 return request('/api/billing/invoice?id='+payment.invoice_id,'GET').then(({pdf})=>{
  if(typeof pdf!=='string'||!pdf)throw new Error('The receipt PDF is unavailable. Try again.');
  const bytes=Uint8Array.from(atob(pdf),c=>c.charCodeAt(0));
  const a=node('a');
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  a.download='Ledgerline-receipt-'+receiptNumber(payment.invoice_id)+'.pdf';
  a.href=url;
  document.body.append(a);
  try{a.click();}
  finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }).catch(e=>onError?.(e.message));
}

export function receiptSheet(payment,{request,onClose}={}){
 const dialog=node('dialog','','rc-dialog');dialog.setAttribute('aria-label','Receipt');
 const sheet=node('article','','rc-sheet');
 const rows=[
  ['Receipt no.',receiptNumber(payment.invoice_id)],
  ['Paid on',stamp(payment.paid_at||payment.created_at)],
  ['Plan',(names[payment.plan]||payment.plan)+' · '+period(payment.months)],
  ['Active until',formatDate(payment.paid_until)],
  ['Method','Crypto via NOWPayments'],
  ['Transaction',payment.transaction_id||'—'],
  ['Status',payment.refunded?'Refunded':'Paid']
 ];
 const head=node('header','','rc-head');
 head.append(node('small','Ledgerline'),node('h2',payment.refunded?'Receipt (refunded)':'Payment received'));
 const list=node('dl','','rc-rows');
 rows.forEach(([k,v],i)=>{const row=node('div','','rc-row');row.style.setProperty('--rc-i',i);row.append(node('dt',k),node('dd',v));list.append(row);});
 const total=node('div','','rc-total');total.style.setProperty('--rc-i',rows.length);
 total.append(node('span','Total paid'),node('strong',money(payment.price_usd_cents)));
 sheet.append(head,list);
 if(payment.discounted){const d=node('p','30% second-payment discount applied.','rc-note');d.style.setProperty('--rc-i',rows.length);sheet.append(d);}
 sheet.append(total);
 const actions=node('div','','rc-actions');
 const close=()=>dialog.close();
 const feedback=node('p','','bill-feedback');
 feedback.setAttribute('role','status');
 const pdf=button('Download PDF',async()=>{
  pdf.disabled=true;renderBillingFeedback(feedback);
  try{await downloadReceipt(request,payment,message=>{
   renderBillingFeedback(feedback,message||'Couldn’t download the receipt. Try again.','warning');
  });}finally{pdf.disabled=false;}
 });
 pdf.classList.add('btn','btn-secondary');
 const done=button('Done',close);done.classList.add('btn','btn-primary');
 actions.append(pdf,done);sheet.append(actions,feedback);dialog.append(sheet);
 dialog.addEventListener('close',()=>{dialog.remove();onClose?.();});
 document.body.append(dialog);dialog.showModal();done.focus({preventScroll:true});
 return dialog;
}

/** A staff access grant is not a transaction and must never offer a paid invoice. */
export function accessConfirmationSheet(event,{onClose}={}){
 const gifted=event.kind==='grant';
 const plan=names[event.plan]??'Pro';
 const name=gifted?'Complimentary access':'Plan access confirmed';
 const dialog=node('dialog','','rc-dialog rc-access');
 dialog.setAttribute('aria-label',name);
 const sheet=node('article','','rc-sheet');
 const head=node('header','','rc-head');
 head.append(node('small','Ledgerline · Access confirmation'),node('h2',name));
 const list=node('dl','','rc-rows');
 function row(key,value,index,joke=false){
  const line=node('div','','rc-row');
  line.style.setProperty('--rc-i',index);
  const detail=node('dd');
  detail.append(joke?node('s',value):document.createTextNode(value));
  line.append(node('dt',key),detail);list.append(line);
 }
 row('Plan',plan,0);
 if(event.activeUntil)row('Active until',formatDate(event.activeUntil),1);
 if(gifted){
  row('Spreadsheet tax','3 coffees',2,true);
  row('Overthinking fee','500 brain cells',3,true);
 }
 const note=node('p',gifted?'Just kidding. '+plan+' is yours, on us.':'An admin approved your plan access after review. This confirmation is not proof of payment.','rc-note');
 note.style.setProperty('--rc-i',4);
 sheet.append(head,list,note);
 if(gifted){
  const total=node('div','','rc-total');total.style.setProperty('--rc-i',5);
  total.append(node('span','Charged'),node('strong','$0.00'));
  sheet.append(total,node('p','Complimentary access. Not a payment receipt.','rc-access-caption'));
 }
 const actions=node('footer','','rc-actions');
 const done=button('Done',()=>dialog.close());done.classList.replace('btn-secondary','btn-primary');
 actions.append(done);sheet.append(actions);dialog.append(sheet);
 dialog.addEventListener('close',()=>{dialog.remove();onClose?.();},{once:true});
 document.body.append(dialog);dialog.showModal();done.focus({preventScroll:true});
 return dialog;
}
