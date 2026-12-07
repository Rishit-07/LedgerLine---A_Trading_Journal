import {showConfirmation} from '../../components/confirmation-motion.js';
import {paginate} from '../../pages/pagination.js';
import {bindMobileSheetDismiss} from '../../pages/mobile-sheet.js';
import {node,button,formatDate,formatResetCountdown} from '../../pages/workspace-ui.js';
import {playBillingIntro} from '../../components/billing-ready.js';
import {planReadyScreen} from './plan-ready.js';
import {receiptSheet,receiptNumber,downloadReceipt} from './receipt.js';
import {billingReturnDestination,billingSuccessPath,subscriptionTerm} from './route.js';
import {checkoutPointer, recoverCheckout, checkoutSheetHistory, checkoutPolling} from './recovery.js';
import './page.css';

const labels={free:'Free',pro:'Pro',mentor:'Mentor'};
const limitRows=(l)=>{const cell=(k,unit)=>[String(l[k].free)+unit,String(l[k].pro)+unit,String(l[k].mentor)+unit];
 return [['Trade journal and process score',1,1,1],['Join clubs and spaces',1,1,1],['Trade replay chart (a month)',...cell('replay','')],['Mistake lab tags (a month)',...cell('mistake','')],
  ['Ask your journal questions (a month)',...cell('coach','')],['AI tokens',l.ai_tokens.free.day.toLocaleString('en-US')+' a day',l.ai_tokens.pro.month.toLocaleString('en-US')+' a month',l.ai_tokens.mentor.month.toLocaleString('en-US')+' a month'],['AI tokens per hour (cooldown)','—',l.ai_tokens.pro.hour.toLocaleString('en-US'),l.ai_tokens.mentor.hour.toLocaleString('en-US')],['AI trade review (a month)',...cell('replay_review','')],['AI habit insight (a month)',...cell('mistake_insight','')],
  ['AI reports and monthly reviews',0,1,1],['MetaTrader report import',l.mt_import.free+' trades a month','Unlimited','Unlimited'],['MetaTrader live sync',0,1,1],
  ['Create private mentor spaces',0,0,1],['Announcements and cohort view',0,0,1]];};
const money=v=>'$'+(Number.isInteger(Number(v))?Number(v):Number(v).toFixed(2));
const cents=(v,cur)=>(cur==='USD'?'$':'₹')+(v/100).toFixed(2);
const section=(key,title)=>'<section class="ws-card n-out bill-section"><h2>'+title+'</h2><div data-bill="'+key+'"></div></section>';
export const billing={
 title:'Subscriptions',description:'Your plan, how you pay, and your receipts.',endpoint:'/api/billing/overview',
 content:'<div class="bill-board n-out"><div data-bill="notice" role="status"></div>'
  + '<div class="bill-topbar"><div class="bill-summary" data-bill="summary"></div><nav class="bill-tabs n-in" aria-label="Subscription sections" role="tablist"><button type="button" class="btn btn-ghost" role="tab" id="bill-tab-plans" aria-controls="bill-panel-plans" data-bill-tab="plans" aria-selected="true">Plans</button><button type="button" class="btn btn-ghost" role="tab" id="bill-tab-usage" aria-controls="bill-panel-usage" data-bill-tab="usage" aria-selected="false">Usage</button><button type="button" class="btn btn-ghost" role="tab" id="bill-tab-invoices" aria-controls="bill-panel-invoices" data-bill-tab="invoices" aria-selected="false">Payments &amp; receipts</button></nav></div>'
  + '<div id="bill-panel-plans" role="tabpanel" aria-labelledby="bill-tab-plans" tabindex="0" data-bill-panel="plans"><header class="bill-head"><div><h2>Choose your plan</h2><p class="bill-sample">Prices in US dollars. Prepaid in crypto, nothing renews by itself.</p></div><div class="bill-period n-in" data-bill="period"></div></header><div class="bill-plans" data-bill="plans"></div><footer class="bill-footer"><div data-bill="actions"></div><small id="bill-availability" data-bill="availability" hidden></small><small>Prepaid. Nothing renews by itself. We remind you 7 days and 1 day before it ends.</small></footer><details class="bill-compare-wrap n-in"><summary>Compare all features and limits</summary><div class="bill-section" data-bill="compare"></div></details></div>'
  + '<div id="bill-panel-usage" role="tabpanel" aria-labelledby="bill-tab-usage" tabindex="0" data-bill-panel="usage" hidden>'+section('usage','Usage this month')+'</div>'
  + '<div id="bill-panel-invoices" role="tabpanel" aria-labelledby="bill-tab-invoices" tabindex="0" data-bill-panel="invoices" hidden><div class="bill-columns"><aside>'+section('profile','Billing details')+section('invoices','Payments and receipts')+'</aside></div><p class="n-in bill-free"><strong>Never behind a paywall</strong> · Loss limits, cooldowns, pre-trade checklist, export and delete account.</p></div>'
  + '<dialog class="bill-payment n-out" aria-labelledby="bill-payment-title"><span class="bill-payment-grip" aria-hidden="true"></span><header><h2 id="bill-payment-title">Pay with crypto</h2><button class="btn btn-secondary" type="button" data-close-payment>Close</button></header><p data-bill="payment-plan"></p><p class="bill-sample"><a href="/terms" target="_blank" rel="noopener">Read the payment, cancellation and refund terms</a></p><div data-bill="crypto"></div><div data-bill="payment-status"><span id="bill-payment-feedback" data-bill="payment-message" role="status"></span><div class="bill-pay-actions" data-bill="pay-actions"></div></div><div data-bill="confirm-payment"></div></dialog></div>',
 async bind(page,{data,request,uid,signal,morph}){
  const el=k=>page.querySelector('[data-bill="'+k+'"]');
  const announcePlan=plan=>{if(Object.hasOwn(labels,plan))page.dispatchEvent(new CustomEvent('ledgerline:plan-changed',{detail:plan,bubbles:true}));};
  announcePlan(data.current);
  const params=new URLSearchParams(location.search);
  const destination=billingReturnDestination(params.get('from'));
  const pointer=checkoutPointer(()=>sessionStorage,'ledgerline.billing.'+uid);
  const sheet=checkoutSheetHistory(history,()=>location.href,uid);
  const saved=recoverCheckout(pointer.read(),data.pendingCheckout,destination);
  let plan=params.get('plan')==='mentor'?'mentor':'pro',term=subscriptionTerm(params),months=term==='yearly'?12:1,busy=false,activeOrder=null,cancelling=false,orderDestination=destination;
  if(!morph&&!saved&&!sheet.isOpen()){const board=el('period').closest('.bill-board');board.hidden=true;await playBillingIntro();board.hidden=false;}
  const toolbar=page.querySelector('.dash-actions');if(toolbar){const notifications=node('a','Notifications','btn btn-secondary');notifications.href='/settings#notifications';toolbar.insertBefore(notifications,toolbar.lastElementChild);}
  const payment=page.querySelector('.bill-payment');
  bindMobileSheetDismiss(payment.querySelector('.bill-payment-grip'), {
    isOpen: () => payment.open, dismiss: () => payment.close(), signal,
  });
  const tabs=[...page.querySelectorAll('[data-bill-tab]')];
  const validTabs=tabs.map(tab=>tab.dataset.billTab);
  const selectTab=(name)=>{
    const tab=validTabs.includes(name)?name:'plans';
    for(const b of tabs){const on=b.dataset.billTab===tab;b.setAttribute('aria-selected',String(on));b.setAttribute('aria-pressed',String(on));b.tabIndex=on?0:-1;}
    for(const p of page.querySelectorAll('[data-bill-panel]'))p.hidden=p.dataset.billPanel!==tab;
  };
  function activateTab(button, focus=false) {
    const tab=button.dataset.billTab;
    selectTab(tab);
    if(location.hash!=='#'+tab)history.replaceState(history.state,'',location.pathname+location.search+'#'+tab);
    if(focus)button.focus();
  }
  tabs.forEach((button,index)=>{
    button.addEventListener('click',()=>activateTab(button));
    button.addEventListener('keydown',event=>{
      const next={ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
      if(!Number.isInteger(next)||event.altKey||event.ctrlKey||event.metaKey)return;
      event.preventDefault();activateTab(tabs[next],true);
    });
  });
  selectTab(location.hash.slice(1));
  el('summary').innerHTML='';
  el('summary').append(node('span','Current plan','bill-summary-label'),node('strong',labels[data.current]??'Free','bill-summary-plan'),...(data.current!=='free'&&data.activeUntil?[node('small','Active until '+formatDate(data.activeUntil)+' · then back to Free unless you extend')]:[]));
  const paymentStatus=el('payment-status');
  let latestNote = '';
  const note=text=>{latestNote=text;const target=payment.open?el('payment-message'):el('notice');if(target.textContent!==text)target.textContent=text;};
  const canCheckout=()=>data.ready&&plan!=='free'&&(plan!=='mentor'||data.verified);
  function openPayment(record=true){
    if(payment.open||(!busy&&!canCheckout()))return;
    if(record)sheet.open();
    el('notice').textContent='';payment.showModal();if(busy)note(latestNote);
  }
  payment.querySelector('[data-close-payment]').onclick=()=>payment.close();
  payment.addEventListener('close',()=>{
    if(payment.open || signal?.aborted || !page.isConnected)return;
    sheet.close();
    if(busy)note(latestNote);
    el('actions').querySelector('.bill-start')?.focus({preventScroll:true});
  });
  window.addEventListener('popstate',()=>{
    if(location.pathname!=='/subscriptions'||signal?.aborted||!page.isConnected)return;
    if(sheet.sync())openPayment(false);
    else if(payment.open)payment.close();
  },{signal});
  function choices(container,options,value,change){
   container.replaceChildren(...options.map(([key,label])=>{const b=button(label,()=>{const restore=document.activeElement===b;change(key);if(restore)Array.from(container.querySelectorAll('button')).find(next=>next.textContent===label)?.focus({preventScroll:true});});b.setAttribute('aria-pressed',String(key===value));return b;}));
  }
  // First payment full price, second 30% off, third onward full price again. The server decides; this mirrors it for display.
  const paid=key=>data.paidCount?.[key]??0;
  const price=(key,n)=>{const p=data.plans[key],full=n===12?p.yearly:p.monthly*n;if(key!=='free'&&paid(key)===1)return {total:n===1?p.intro:Math.round(full*70)/100,full,intro:true};if(key==='pro'&&data.discount)return {total:Math.round(full*(100-data.discount.percent))/100,full,intro:true,reward:true};return {total:full,full,intro:false};};
  function termChange(key){term=key;months=key==='monthly'?1:12;paint();}
  function paint(){
   choices(el('period'),[['monthly','Monthly'],['yearly','Yearly · 2 months free']],term,termChange);
   const cards=Object.entries(labels).map(([key,label])=>{
    const card=node('article','','ws-card n-out bill-plan');card.dataset.selected=String(key===plan);card.dataset.plan=key;
    const head=node('header');head.append(node('h2',label));if(key!=='free')head.append(node('small',key==='pro'?'Most chosen':'Verified mentors only'));
    const quote=price(key,term==='monthly'?1:12),intro=key!=='free'&&quote.intro;
    if(intro){const deal=node('div','','bill-deal'),was=node('s',money(quote.full),'bill-was');deal.append(was,node('span',(quote.reward?data.discount.percent:30)+'% off','bill-off'));card.append(head,deal);}else card.append(head);
    const per=term==='monthly'?'month':'year',next=key==='pro'&&quote.reward?' · Streak reward applied to this payment. Use it by '+new Date(data.discount.useUntil).toLocaleDateString('en-IN',{day:'numeric',month:'short'}):key==='free'?'':paid(key)===0?' · First payment is full price, your next one is 30% off':paid(key)===1?' · 30% off this payment, the one after is full price':'';
    card.append(node('strong',money(quote.total),'bill-price'),node('small','per '+per+next));
    const blurb={free:'Everything needed to journal and size trades safely.',pro:'Far higher limits on Trade replay, Mistake lab and Ask your journal, plus AI reports.',mentor:'Pro, plus private teaching spaces for your students.'};head.after(node('p',blurb[key]));
    const choose=button(key===data.current?'Current plan':key==='mentor'&&!data.verified?'Verify first':key===plan?'Selected':'Choose '+label,()=>{
     if(key==='mentor'&&!data.verified){location.assign('/mentor-verification');return;}
     const restore=document.activeElement===choose;plan=key;paint();
     if(restore)el('plans').querySelector('[data-bill-choice="'+key+'"]')?.focus({preventScroll:true});
    });choose.dataset.billChoice=key;choose.disabled=key===data.current||busy;choose.setAttribute('aria-pressed',String(plan===key));card.append(choose);return card;
   });el('plans').replaceChildren(...cards);
   const crypto=el('crypto');crypto.replaceChildren();
   if(plan!=='free'){
    const box=node('section','','ws-card n-out bill-section');crypto.append(box);
    box.append(node('p','Prepaid access paid in crypto. Nothing renews by itself, and periods add to what you already have. You choose the coin on the secure NOWPayments page. If a payment is not completed in time, start a new one.'),node('h3','Period'));
    const group=node('div','','bill-options');box.append(group);
    choices(group,[1,3,12].map(n=>{const p=price(plan,n);return [n,n+' month'+(n===1?'':'s')+' · '+money(p.total)+(p.intro?' · 30% off':'')];}),months,n=>{months=n;term=n===12?'yearly':'monthly';paint();});
   }
   el('payment-plan').textContent=plan==='free'?'':labels[plan]+' · '+months+' month'+(months===1?'':'s')+' · '+money(price(plan,months).total);
   const confirm=button('Create payment link',checkout);
   confirm.classList.replace('btn-secondary','btn-primary');confirm.classList.add('subscription-cta');confirm.disabled=busy||!canCheckout();
   el('confirm-payment').replaceChildren(...(busy?[]:[confirm]));
   const actions=el('actions');
   const start=button(busy?'View payment':labels[plan]===labels[data.current]?'Extend '+labels[plan]:'Start '+labels[plan],()=>openPayment());
   start.classList.replace('btn-secondary','btn-primary');start.classList.add('bill-start','subscription-cta');start.disabled=!busy&&!canCheckout();
   const availability=el('availability');
   availability.hidden=!start.disabled;
   availability.textContent=!start.disabled?'':plan==='free'?'No payment is needed for the Free plan.':plan==='mentor'&&!data.verified?'Verify as a mentor before starting this plan.':'Paid checkout isn’t available right now. You can still compare plans.';
   if(start.disabled)start.setAttribute('aria-describedby',availability.id);
   start.setAttribute('aria-haspopup','dialog');
   actions.replaceChildren(start);
   if(busy)for(const b of el('crypto').querySelectorAll('button'))b.disabled=true;
  }
  function showPaymentLink(url,label) {
   const link=node('a',label,'btn btn-primary subscription-cta');
   link.href=url;link.target='_blank';link.rel='noopener noreferrer';
   link.setAttribute('aria-describedby','bill-payment-feedback');
   payActions().replaceChildren(link,cancelButton());
   return link;
  }
  async function checkout(){
   if(busy||!canCheckout())return;
   const transferFocus=payment.contains(document.activeElement);
   busy=true;paint();note('Preparing your payment link…');
   try{
    const order=await request('/api/billing/checkout','POST',{plan,months});activeOrder=order.id;
    orderDestination=destination;pointer.save({id:order.id,destination});
    if(signal?.aborted)return;
    if(order.url){
      const link=showPaymentLink(order.url,'Open secure payment');
      note('Opens NOWPayments in a new tab. Return here to check your payment status.');
      if(payment.open&&transferFocus)link.focus();
    }else note('Your existing payment link is still being prepared…');
    void polling.resume();
   }catch(e){if(signal?.aborted)return;busy=false;paint();note(e.message);if(payment.open&&transferFocus)el('confirm-payment').querySelector('button')?.focus();}
  }
  const payActions=()=>paymentStatus.querySelector('[data-bill=pay-actions]');
  function cancelButton(){
    const cancel=button('Cancel payment',async()=>{
      const id=activeOrder;if(!id||cancelling)return;
      cancelling=true;cancel.disabled=true;
      try{
        await request('/api/billing/cancel','POST',{id});
        if(id===activeOrder&&!signal?.aborted){reset();note('Payment cancelled. You can start again any time.');}
      }catch(e){if(id===activeOrder&&!signal?.aborted)note(e.message);}
      finally{cancelling=false;cancel.disabled=false;}
    });
    return cancel;
  }
  function reset(){polling.pause();activeOrder=null;payActions()?.replaceChildren();el('payment-message').textContent='';pointer.clear();busy=false;paint();}
  async function poll(){
   const id=activeOrder;if(!id||!page.isConnected)return;
   try{
    const state=await request('/api/billing/status?id='+encodeURIComponent(id),'GET');if(id!==activeOrder||signal?.aborted)return;
    if(state.confirmed){
      const next=billingSuccessPath(orderDestination);
      reset();
      // Keep this history entry while showing the post-payment confirmation.
      sheet.clear();
      if(payment.open)payment.close();
      const overview=request('/api/billing/overview','GET').catch(()=>null);void overview.then(fresh=>announcePlan(fresh?.current));
      showConfirmation('payment','Your '+labels[state.plan]+' access is active.',async()=>{
        const fresh=await overview;const go=()=>location.assign(next);
        const receipt=fresh?.payments?.find(p=>p.id===String(id)&&p.invoice_id);
        planReadyScreen(state.plan,data.plans[state.plan].features,()=>receipt?receiptSheet(receipt,{request,note,onClose:go}):go(),fresh?.activeUntil??null);
      });return;
    }
    if(Object.hasOwn(labels,state.plan)&&[1,3,12].includes(Number(state.months))&&(plan!==state.plan||months!==Number(state.months))){
     plan=state.plan;months=Number(state.months);term=months===12?'yearly':'monthly';paint();
    }
    if(state.payment_state==='waiting'&&!payActions().children.length&&state.hosted_url){
     showPaymentLink(state.hosted_url,'Resume secure payment');
     note('Payment not completed. Open NOWPayments in a new tab to continue.');
    }
    if(['expired','failed','cancelled'].includes(state.payment_state)){reset();note('That payment '+state.payment_state+'. If you already sent funds, they are checked automatically. Otherwise start again.');return;}
    const updates={underpaid:'The amount sent was short. The team will review it. Don’t send another payment while you wait.',
     needs_review:'The team is reviewing this payment. You’ll get an update when the review is complete.',
     confirming:'Payment detected. Waiting for the network to confirm it.'};
    if(Object.hasOwn(updates,state.payment_state)){
     const restore=payActions().contains(document.activeElement);payActions().replaceChildren();
     note(updates[state.payment_state]);
     if(restore&&payment.open)payment.querySelector('[data-close-payment]').focus();
    }
   }catch(e){
     if(id!==activeOrder||signal?.aborted)return;
     if(e.status===404){
       reset();
       const pending=recoverCheckout(null,data.pendingCheckout,destination);
       if(pending&&pending.id!==id){restore(pending);return;}
       note('That payment link is no longer available. You can start again.');return;
     }
     note('Couldn’t check the payment status. Retrying automatically…');
   }
  }
  const polling=checkoutPolling(poll,{eligible:()=>Boolean(activeOrder)&&page.isConnected&&!signal?.aborted&&!document.hidden&&navigator.onLine!==false});
  function restore(order){
    busy=true;activeOrder=order.id;orderDestination=order.destination??destination;pointer.save(order);
    if(Object.hasOwn(labels,order.plan)&&[1,3,12].includes(Number(order.months))){
      plan=order.plan;months=Number(order.months);term=months===12?'yearly':'monthly';
    }
    paint();if(sheet.isOpen())openPayment(false);
    note('Checking your existing payment. You don’t need to pay again.');void polling.resume();
  }
  const table=node('table');table.innerHTML='<thead><tr><th>Feature</th><th>Free</th><th>Pro</th><th>Mentor</th></tr></thead>';
  const rows=limitRows(data.limits);
  for(const row of rows){const tr=table.insertRow();row.forEach((value,i)=>tr.insertCell().textContent=i?(typeof value==='string'?value:value?'✓':'—'):value);}
  el('compare').append(table);
  Object.values(labels).forEach((label,i)=>{const details=node('details','','bill-mobile');details.append(node('summary',label));for(const row of rows)details.append(node('p',(typeof row[i+1]==='string'?row[i+1]+' · ':row[i+1]?'✓ ':'— ')+row[0]));el('compare').append(details);});
  for(const tool of data.tools){const row=node('div','','bill-usage-row'),meter=node('progress');meter.max=tool.limit??Math.max(1,tool.used);meter.value=tool.used;const reset=formatResetCountdown(tool.resetsAt);row.append(node('span',tool.name+(reset?' · '+reset:'')),node('strong',tool.limit===null?tool.used+' used, no limit':tool.used+' of '+tool.limit),meter);el('usage').append(row);}
  el('usage').append(node('p','Counted per calendar month (UTC). Limits reset on the 1st.','bill-usage-note'));
  const form=node('form','','ws-form');for(const [name,label] of [['billing_name','Name on invoice'],['gstin','GSTIN (optional)'],['address','Billing address']]){const field=node('label',label),input=node('input');input.name=name;input.value=data.profile[name]??'';input.required=name==='billing_name';field.append(input);form.append(field);}
  const save=node('button','Save details','btn btn-secondary');form.append(node('p','Invoices are sent to '+data.profile.email),save);el('profile').append(form);
  form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{await request('/api/billing/profile','PUT',Object.fromEntries(new FormData(form)));note('Invoice details saved.');}catch(err){note(err.message);}finally{save.disabled=false;}};
  const statusText=r=>r.refunded?'Refunded':r.payment_state==='paid'?'Paid':({expired:'Expired',failed:'Failed',cancelled:'Cancelled',underpaid:'Underpaid',needs_review:'Under review',confirming:'Confirming'})[r.payment_state]||'Pending';
  const invoiceList=node('div','','bill-invoice-list');el('invoices').append(invoiceList);
  for(const row of data.payments){const entry=node('div','','bill-invoice');const detail=node('span',formatDate(row.created_at)+' · '+labels[row.plan]+' '+row.months+(row.months===1?' month':' months')+(row.discounted?' · 30% off':''));entry.append(node('strong',row.invoice_id?receiptNumber(row.invoice_id):'Pending'),detail,node('span',cents(row.price_usd_cents,'USD')+' · '+statusText(row)));
   if(row.invoice_id){entry.append(button('View',()=>receiptSheet(row,{request,note})),button('PDF',()=>downloadReceipt(request,row,note)));}
   invoiceList.append(entry);}
  paginate(invoiceList,'Payments',5);
  if(!data.payments.length)el('invoices').append(node('p','Your first receipt appears here after payment.'));
  const ended=data.orders.find(o=>Date.parse(o.paid_until)<Date.now());if(ended)note('Your '+labels[ended.plan]+' period ended. Extend within 3 days to keep access.');
  if(saved)restore(saved);else {paint();if(sheet.isOpen())openPayment(false);}
  let checking = false;
  async function refreshPlan() {
    if (checking || document.hidden || busy || payment.open || !page.isConnected) return;
    checking = true;
    try {
      const latest = await request('/api/billing/overview', 'GET');
      if (!signal?.aborted && !busy && !payment.open && (latest.current !== data.current || latest.activeUntil !== data.activeUntil)) {
        announcePlan(latest.current);
        location.reload();
      }
    } catch { /* A later visit to the tab retries. */ }
    finally { checking = false; }
  }
  const returned=()=>{if(activeOrder)void polling.resume();else void refreshPlan();};
  document.addEventListener('visibilitychange',()=>document.hidden?polling.pause():returned(),{signal});
  window.addEventListener('pageshow',event=>{if(event.persisted)returned();},{signal});
  window.addEventListener('online',returned,{signal});
  window.addEventListener('offline',polling.pause,{signal});
  window.addEventListener('pagehide',polling.pause,{signal});
  signal?.addEventListener('abort',polling.pause,{once:true});
 }
};
