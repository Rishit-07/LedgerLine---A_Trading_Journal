import {showPaymentSuccess} from '../../components/confirmation-motion.js';
import {paginate} from '../../pages/pagination.js';
import {bindMobileSheetDismiss} from '../../pages/mobile-sheet.js';
import {node,button,formatDate,formatResetCountdown} from '../../pages/workspace-ui.js';
import '../../components/card-surface.css';
import '../../components/billing-ready.css';
import {money, periodLabel, periods, settledPaymentSummary, planNames as labels, subscriptionOffer} from './offer.js';
import {planReadyScreen} from './plan-ready.js';
import {receiptSheet,receiptNumber,downloadReceipt} from './receipt.js';
import {billingReturnDestination,billingSuccessPath,subscriptionTerm} from './route.js';
import {checkoutPointer, recoverCheckout, checkoutSheetHistory, checkoutPolling} from './recovery.js';
import {renderBillingFeedback} from './feedback.js';
import {SPONSORED_SEATS} from '../mentorship/seats.js';
import {publishPlanSnapshot} from './plan-snapshot.js';
import './page.css';

const limitRows=(l)=>{const cell=(k,unit)=>[String(l[k].free)+unit,String(l[k].pro)+unit,String(l[k].mentor)+unit];
 return [['Trade journal and process score',1,1,1],['Join clubs and spaces',1,1,1],['Trade replay chart (a month)',...cell('replay','')],['Mistake lab tags (a month)',...cell('mistake','')],
  ['Ask your journal questions (every 3 days)',...cell('coach','')],['AI tokens',l.ai_tokens.free.day.toLocaleString('en-US')+' a day',l.ai_tokens.pro.month.toLocaleString('en-US')+' a month',l.ai_tokens.mentor.month.toLocaleString('en-US')+' a month'],['AI tokens per hour (cooldown)','—',l.ai_tokens.pro.hour.toLocaleString('en-US'),l.ai_tokens.mentor.hour.toLocaleString('en-US')],['AI trade review (a month)',...cell('replay_review','')],['AI habit insight (a month)',...cell('mistake_insight','')],
  ['AI reports and monthly reviews',0,1,1],['MetaTrader report import',l.mt_import.free+' trades a month','Unlimited','Unlimited'],['MetaTrader live sync',0,1,1],
  ['Create private mentor spaces',0,0,1],['Student seats covered by your plan',0,0,'Up to '+SPONSORED_SEATS],['Announcements and cohort view',0,0,1]];};
const cents=(v,cur)=>(cur==='USD'?'$':'₹')+(v/100).toFixed(2);
const paymentLabels={waiting:'Pending',confirming:'Confirming',underpaid:'Underpaid',needs_review:'Under review',paid:'Paid',failed:'Failed',expired:'Expired',cancelled:'Cancelled',refunded:'Refunded'};
const section=(key,title)=>'<section class="ws-card n-out bill-section"><h2>'+title+'</h2><div data-bill="'+key+'"></div></section>';
export const billing={
 title:'Subscriptions',description:'Your plan, how you pay, and your receipts.',endpoint:'/api/billing/overview',
 content:'<div class="bill-board n-out"><div data-bill="notice" class="bill-feedback" role="status" aria-atomic="true"></div>'
  + '<div class="bill-topbar"><div class="bill-summary" data-bill="summary"></div><nav class="bill-tabs n-in" aria-label="Subscription sections" role="tablist"><button type="button" class="btn btn-ghost" role="tab" id="bill-tab-plans" aria-controls="bill-panel-plans" data-bill-tab="plans" aria-selected="true">Plans</button><button type="button" class="btn btn-ghost" role="tab" id="bill-tab-usage" aria-controls="bill-panel-usage" data-bill-tab="usage" aria-selected="false">Usage</button><button type="button" class="btn btn-ghost" role="tab" id="bill-tab-invoices" aria-controls="bill-panel-invoices" data-bill-tab="invoices" aria-selected="false">Payments &amp; receipts</button></nav></div>'
  + '<div id="bill-panel-plans" role="tabpanel" aria-labelledby="bill-tab-plans" tabindex="0" data-bill-panel="plans">'
  + '<header class="bill-hero"><div class="bill-hero-copy"><p class="bill-kicker">BUILT FOR YOUR REVIEW ROUTINE</p><h2>Turn your trade history into a plan for the next session.</h2><p>Start with a journal and rules. Add deeper review, MT5 sync, or a private space when you need it.</p><button type="button" class="btn btn-secondary" data-bill="jump">Compare plans</button></div>'
  + '<div class="n-in bill-workflow"><span class="bill-kicker">THE REVIEW LOOP</span><ol><li><strong>Log the trade</strong><span>Record your setup, rules, and what actually happened.</span></li><li><strong>Review the decisions</strong><span>Replay a trade and spot repeat mistakes.</span></li><li><strong>Pick one thing to change</strong><span>Use your journal and reports to guide your next review.</span></li></ol></div></header>'
  + '<section class="bill-plan-section" aria-labelledby="bill-plan-heading"><header class="bill-head"><div><h2 id="bill-plan-heading">Choose your plan</h2><p class="bill-sample">All prices are in USD. Pay once in crypto for the period you choose.</p></div><div class="bill-period n-in" data-bill="period" role="group" aria-label="Payment period"></div></header><div class="bill-plans" data-bill="plans" role="group" aria-label="Subscription plans"></div></section>'
  + '<footer class="bill-footer" data-bill="checkout-bar"><div class="bill-checkout-copy"><strong data-bill="selected"></strong><small id="bill-availability" data-bill="availability"></small></div><div data-bill="actions"></div></footer>'
  + '<section class="bill-compare-wrap n-in" aria-labelledby="bill-compare-title"><header class="bill-comparison-head"><div><h2 id="bill-compare-title" tabindex="-1">Compare what’s included</h2><p>Journal, risk controls, and data export are part of Free.</p></div></header><div class="bill-section" data-bill="compare"></div></section>'
  + '<section class="bill-questions" aria-labelledby="bill-faq-title"><div><p class="bill-kicker">GOOD TO KNOW</p><h2 id="bill-faq-title">Before you pay</h2><p>Know what happens after checkout and when your access ends.</p><a href="/support">Get billing help</a></div><div data-bill="faq"></div></section></div>'
  + '<div id="bill-panel-usage" role="tabpanel" aria-labelledby="bill-tab-usage" tabindex="0" data-bill-panel="usage" hidden>'+section('usage','Your usage and limits')+'</div>'
  + '<div id="bill-panel-invoices" role="tabpanel" aria-labelledby="bill-tab-invoices" tabindex="0" data-bill-panel="invoices" hidden>'+section('invoices','Payments and receipts')+section('profile','Billing details')+section('complimentary','Complimentary access history')+'<p class="n-in bill-free"><strong>Never behind a paywall</strong> · Loss limits, cooldowns, pre-trade checklist, export and delete account.</p></div>'
  + '<dialog class="bill-payment n-out" aria-labelledby="bill-payment-title" aria-describedby="bill-payment-summary"><span class="bill-payment-grip" aria-hidden="true"></span><header><h2 id="bill-payment-title">Review payment</h2><button class="btn btn-secondary" type="button" data-close-payment data-hit-close aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header><div id="bill-payment-summary" class="n-in bill-payment-summary"><span data-bill="payment-plan"></span><strong data-bill="payment-total"></strong><small data-bill="payment-explain"></small><small class="bill-payment-fees">Any wallet or network fees are separate and depend on how you pay.</small></div><div data-bill="payment-status"><span id="bill-payment-feedback" data-bill="payment-message" class="bill-feedback" role="status" aria-atomic="true"></span><div class="bill-pay-actions" data-bill="pay-actions"></div></div><div data-bill="confirm-payment"></div><div data-bill="crypto"></div><p class="bill-sample"><a href="/terms" target="_blank" rel="noopener">Read the payment, cancellation and refund terms</a></p></dialog></div>',
 async bind(page,{data,request,uid,signal}){
  const el=k=>page.querySelector('[data-bill="'+k+'"]');
  const announcePlan=(plan,activeUntil)=>{
    if(!Object.hasOwn(labels,plan))return;
    publishPlanSnapshot(uid,plan,activeUntil);
    page.dispatchEvent(new CustomEvent('ledgerline:plan-changed',{detail:plan,bubbles:true}));
  };
  announcePlan(data.current,data.activeUntil);
  const params=new URLSearchParams(location.search);
  const destination=billingReturnDestination(params.get('from'));
  const pointer=checkoutPointer(()=>sessionStorage,'ledgerline.billing.'+uid);
  const sheet=checkoutSheetHistory(history,()=>location.href,uid);
  const saved=recoverCheckout(pointer.read(),data.pendingCheckout,destination);
  const requestedPlan = params.get('plan');
  const entryPlan = ['free','pro','mentor'].includes(requestedPlan) ? requestedPlan : null;
  let plan = entryPlan ?? (data.current === 'free' ? 'pro' : data.current), months = subscriptionTerm(params)==='yearly'?12:1;
  if (plan === 'mentor' && !data.verified && !entryPlan) plan = 'pro';
  let busy=false,activeOrder=null,orderCents=null,cancelling=false,orderDestination=destination,paymentTrigger;
  el('jump').onclick=()=>{
    const comparison=page.querySelector('#bill-compare-title');
    comparison.focus({preventScroll:true});comparison.scrollIntoView({block:'start'});
  };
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
  el('summary').append(node('span','Current plan','bill-summary-label'),node('strong',labels[data.current]??'Free','bill-summary-plan'),...(data.current!=='free'&&data.activeUntil?[node('small','Access through '+formatDate(data.activeUntil)+' · no automatic renewal')]:[]));
  const paymentStatus=el('payment-status');
  let latestNote = [];
  const note=(text,tone='info')=>{
    latestNote=[text,tone];
    renderBillingFeedback(payment.open?el('payment-message'):el('notice'),...latestNote);
  };
  const warn=text=>note(text,'warning');
  const canCheckout=()=>data.ready&&plan!=='free'&&(plan!=='mentor'||data.verified);
  function openPayment(record=true){
    if(payment.open||(!busy&&!canCheckout()))return;
    if(record){paymentTrigger=document.activeElement;sheet.open();}
    renderBillingFeedback(el('notice'));
    payment.showModal();
    if(busy)note(...latestNote);
    else {latestNote=[];renderBillingFeedback(el('payment-message'));}
  }
  payment.querySelector('[data-close-payment]').onclick=()=>payment.close();
  payment.addEventListener('close',()=>{
    if(payment.open || signal?.aborted || !page.isConnected)return;
    sheet.close();
    note(...latestNote);
    const focus=paymentTrigger?.isConnected?paymentTrigger:el('actions').querySelector('.bill-start');
    focus?.focus({preventScroll:true});
  });
  window.addEventListener('popstate',()=>{
    if(location.pathname!=='/subscriptions'||signal?.aborted||!page.isConnected)return;
    if(sheet.sync())openPayment(false);
    else if(payment.open)payment.close();
  },{signal});
  function choices(container,options,value,change){
   container.replaceChildren(...options.map(([key,label])=>{const b=button(label,()=>{const restore=document.activeElement===b;change(key);if(restore)Array.from(container.querySelectorAll('button')).find(next=>next.textContent===label)?.focus({preventScroll:true});});b.setAttribute('aria-pressed',String(key===value));return b;}));
  }
  function price(key, n=months){return subscriptionOffer(data,key,n);}
  const chooseCopy = {free:'Keep a consistent journal and trade by your own rules.',pro:'Review what happened, spot recurring mistakes, and keep your journal in sync.',mentor:'Give students a private space and follow how the cohort is progressing.'};
  const chooseFeatures = {
    free:['Trade journal, process score, and risk controls', 'Import '+data.limits.mt_import.free+' MT5 trades per month', 'Try Trade Replay and Ask your journal'],
    pro:['Trade Replay, Mistake Lab, and AI reports', 'More room for Ask your journal and AI reviews', 'Unlimited MT5 report imports and live sync'],
    mentor:['Everything in Pro, with higher review limits', 'A private space with up to '+SPONSORED_SEATS+' student seats, free for your students', 'See cohort activity and post announcements'],
  };
  function paintQuote() {
    if(plan==='free'){el('payment-plan').textContent='';el('payment-total').textContent='';return;}
    el('payment-plan').textContent=labels[plan]+' · '+periodLabel(months)+' prepaid';
    el('payment-total').textContent=busy && orderCents == null ? 'Checking total…' : (orderCents == null ? 'Estimated total · ' : 'Total due · ')+money(orderCents ?? price(plan).total)+' USD';
    el('payment-explain').textContent=busy && orderCents!=null?'NOWPayments shows the equivalent crypto amount.':'The final total is confirmed before you send payment.';
  }
  function paint(){
   choices(el('period'),periods,months,n=>{months=n;paint();});
   for(const key of el('period').querySelectorAll('button'))key.disabled=busy;
   const cards=Object.entries(labels).map(([key,label])=>{
    const selected=key===plan,current=key===data.current;
    const card=node('article','','ws-card n-out bill-plan');card.dataset.selected=String(selected);card.dataset.plan=key;
    const head=node('header');head.append(node('h3',label));
    const badge=current?'Current plan':key==='pro'?'For regular traders':key==='mentor'&&!data.verified?'Verification required':'';
    if(badge)head.append(node('small',badge));
    card.append(head,node('p',chooseCopy[key],'bill-plan-blurb'));
    const q=price(key), amount=node('div','','bill-plan-amount');
    amount.append(node('strong',money(q.total),'bill-price'));
    amount.append(node('small',key==='free'?'Free plan · no payment': 'USD total · '+periodLabel(months)+' prepaid'));
    if(key!=='free'&&q.monthlyEquivalent!==null)amount.append(node('small',money(q.monthlyEquivalent)+'/mo equivalent'));
    if(key!=='free'&&q.percent) {
      const discount=node('p','','bill-discount');
      discount.append(node('s',money(q.full)),document.createTextNode(' · '+q.percent+'% off '+(q.source==='second'?'your second payment':'with a streak reward')));
      amount.append(discount);
    }
    if(key!=='free'&&q.annualSaving>0)amount.append(node('small','Yearly price saves '+money(q.annualSaving)+' vs 12 regular monthly payments.'));
    card.append(amount);
    const features=node('ul','','bill-features');
    for(const line of chooseFeatures[key])features.append(node('li',line));
    card.append(features);
    const choose=button(selected?'Selected':key===data.current?'Select '+label+' again':'Select '+label,()=>{
      const restore=document.activeElement===choose;plan=key;paint();
      if(restore)el('plans').querySelector('[data-bill-choice="'+key+'"]')?.focus({preventScroll:true});
    });
    choose.dataset.billChoice=key;choose.disabled=busy;choose.setAttribute('aria-pressed',String(selected));choose.setAttribute('aria-label','Select '+label+' plan');
    card.append(choose);return card;
   });
   el('plans').replaceChildren(...cards);
   const crypto=el('crypto');crypto.replaceChildren();
   if(plan!=='free'){
    const next=node('ol','','bill-payment-steps');
    for(const step of ['Create your payment link.','Choose your coin and network on NOWPayments.','Return here to track confirmation.'])next.append(node('li',step));
    crypto.append(next);
   }
   paintQuote();
   const confirm=button('Create payment link',checkout);
   confirm.classList.replace('btn-secondary','btn-primary');confirm.classList.add('subscription-cta');confirm.disabled=busy||!canCheckout();
   el('confirm-payment').replaceChildren(...(busy?[]:[confirm]));
   const actions=el('actions');
   const verify=!busy&&plan==='mentor'&&!data.verified;
   const start=button(busy?'View payment':verify?'Verify as a mentor':plan==='free'?'Back to dashboard' :plan===data.current?'Extend '+labels[plan]:'Review '+labels[plan]+' payment',()=>{
      if(verify){location.assign('/mentor-verification');return;}
      if(plan==='free'){location.assign('/dashboard');return;}
      openPayment();
   });
   start.classList.replace('btn-secondary',plan==='free'?'btn-secondary':'btn-primary');start.classList.add('bill-start','subscription-cta');
   start.disabled=!busy&&!verify&&plan!=='free'&&!canCheckout();
   const summary=el('selected'),availability=el('availability');
   summary.textContent=busy?'Payment in progress':plan==='free'?'Free plan':labels[plan]+' · '+money(price(plan).total)+' USD';
   availability.textContent=busy?'Check the existing order before paying again.':plan==='free'?'No payment needed.':verify?'Mentor requires verification.':start.disabled?'Paid checkout is temporarily unavailable.':periodLabel(months)+' prepaid · No auto-renewal';
   start.setAttribute('aria-describedby',availability.id);
   if(!verify&&plan!=='free')start.setAttribute('aria-haspopup','dialog');
   actions.replaceChildren(start);
  }
  let lastPaymentLinkOpen = null;
  function showPaymentLink(url,label) {
   const link=node('a',label,'btn btn-primary subscription-cta');
   link.href=url;link.target='_blank';link.rel='noopener noreferrer';
   link.setAttribute('aria-describedby','bill-payment-feedback');
   link.addEventListener('click',event=>{
     const now=performance.now();
     if(lastPaymentLinkOpen?.id===activeOrder&&now-lastPaymentLinkOpen.at<1000){event.preventDefault();return;}
     lastPaymentLinkOpen={id:activeOrder,at:now};
   });
   payActions().replaceChildren(link,cancelButton());
   return link;
  }
  async function checkout(){
   if(busy||!canCheckout())return;
   const transferFocus=payment.contains(document.activeElement);
   busy=true;paint();note('Preparing your payment link…');
   try{
    const order=await request('/api/billing/checkout','POST',{plan,months});activeOrder=order.id;
    orderCents=Number.isSafeInteger(order.cents)?order.cents:null;
    if(!signal?.aborted)paintQuote();
    orderDestination=destination;pointer.save({id:order.id,destination});
    if(signal?.aborted)return;
    if(order.url){
      const link=showPaymentLink(order.url,'Open secure payment');
      note('Opens NOWPayments in a new tab. Return here to check your payment status.');
      if(payment.open&&transferFocus)link.focus();
    }else note('Your existing payment link is still being prepared…');
    void polling.resume();
   }catch(e){if(signal?.aborted)return;busy=false;paint();warn(e.message);if(payment.open&&transferFocus)el('confirm-payment').querySelector('button')?.focus();}
  }
  const payActions=()=>paymentStatus.querySelector('[data-bill=pay-actions]');
  function cancelButton(){
    const cancel=button('Cancel payment',async()=>{
      const id=activeOrder;if(!id||cancelling)return;
      cancelling=true;cancel.disabled=true;
      try{
        await request('/api/billing/cancel','POST',{id});
        if(id===activeOrder&&!signal?.aborted){reset();updatePaymentState(id,'cancelled');note('Payment cancelled. You can start again any time.');}
      }catch(e){if(id===activeOrder&&!signal?.aborted)warn(e.message);}
      finally{cancelling=false;cancel.disabled=false;}
    });
    return cancel;
  }
  function reset(){polling.pause();activeOrder=null;orderCents=null;payActions()?.replaceChildren();latestNote=[];renderBillingFeedback(el('payment-message'));renderBillingFeedback(el('notice'));pointer.clear();busy=false;paint();}
  async function poll(){
   const id=activeOrder;if(!id||!page.isConnected)return;
   try{
    const state=await request('/api/billing/status?id='+encodeURIComponent(id),'GET');if(id!==activeOrder||signal?.aborted)return;
    if(state.confirmed){
      if(state.reviewCredited){
        reset();
        if(payment.open)payment.close();
        note('Review complete. Your plan access is active.');
        void refreshPlan();
        return;
      }
      const next=billingSuccessPath(orderDestination);
      reset();
      // Keep this history entry while showing the post-payment confirmation.
      sheet.clear();
      if(payment.open)payment.close();
      const overview=request('/api/billing/overview','GET').catch(()=>null);void overview.then(fresh=>announcePlan(fresh?.current,fresh?.activeUntil));
      const go=()=>location.assign(next);
      const unlock=async()=>{
        const fresh=await overview;
        const features=data.plans[state.plan]?.features;
        if(features)planReadyScreen(state.plan,features,go,fresh?.activeUntil??null);
        else go();
      };
      showPaymentSuccess({paymentId:id,summary:settledPaymentSummary(state),onDismiss:unlock,viewReceipt:async()=>{
        const fresh=await overview;
        const receipt=fresh?.payments?.find(p=>String(p.id)===String(id)&&p.invoice_id);
        if(receipt)receiptSheet(receipt,{request,onClose:unlock});
        else { selectTab('invoices'); note('Receipt not available yet. Try reopening Payments & receipts.'); }
      }});return;
    }
    if(Object.hasOwn(labels,state.plan)&&[1,3,12].includes(Number(state.months))&&(plan!==state.plan||months!==Number(state.months))){
     plan=state.plan;months=Number(state.months);paint();
    }
    if(Number.isSafeInteger(state.price_usd_cents)){orderCents=state.price_usd_cents;paintQuote();}
    if(state.payment_state==='waiting'&&!payActions().children.length&&state.hosted_url){
     showPaymentLink(state.hosted_url,'Resume secure payment');
     note('Payment not completed. Open NOWPayments in a new tab to continue.');
    }
    if(['expired','failed','cancelled'].includes(state.payment_state)){reset();updatePaymentState(id,state.payment_state);note('That payment '+state.payment_state+'. If you already sent funds, they are checked automatically. Otherwise start again.',state.payment_state==='cancelled'?'info':'warning');return;}
    const updates={underpaid:'The amount sent was short. The team will review it. Don’t send another payment while you wait.',
     needs_review:'The team is reviewing this payment. You’ll get an update when the review is complete.',
     confirming:'Payment detected. Waiting for the network to confirm it.'};
    if(Object.hasOwn(updates,state.payment_state)){
     const restore=payActions().contains(document.activeElement);payActions().replaceChildren();
     note(updates[state.payment_state],state.payment_state==='confirming'?'info':'warning');
     if(restore&&payment.open)payment.querySelector('[data-close-payment]').focus();
    }
   }catch(e){
     if(id!==activeOrder||signal?.aborted)return;
     if(e.status===404){
       reset();
       const pending=recoverCheckout(null,data.pendingCheckout,destination);
       if(pending&&pending.id!==id){restore(pending);return;}
       warn('That payment link is no longer available. You can start again.');return;
     }
     warn('Couldn’t check the payment status. Retrying automatically…');
   }
  }
  const polling=checkoutPolling(poll,{eligible:()=>Boolean(activeOrder)&&page.isConnected&&!signal?.aborted&&!document.hidden&&navigator.onLine!==false});
  function restore(order){
    busy=true;activeOrder=order.id;orderDestination=order.destination??destination;pointer.save(order);
    if(Object.hasOwn(labels,order.plan)&&[1,3,12].includes(Number(order.months))){
      plan=order.plan;months=Number(order.months);
    }
    paint();if(sheet.isOpen())openPayment(false);
    note('Checking your existing payment. You don’t need to pay again.');void polling.resume();
  }
  const table=node('table');
  const heading=table.createTHead().insertRow();
  for(const name of ['Feature',...Object.values(labels)]){const th=node('th',name);th.scope='col';heading.append(th);}
  const body=table.createTBody();
  for(const [name,...values] of limitRows(data.limits)){
    const row=body.insertRow();const label=node('th',name);label.scope='row';row.append(label);
    values.forEach((value,i)=>{
      const cell=row.insertCell();cell.dataset.column=Object.keys(labels)[i];
      if(typeof value==='string')cell.textContent=value;
      else {cell.setAttribute('aria-label',value?'Included':'Not included');const glyph=node('span',value?'✓':'—');glyph.setAttribute('aria-hidden','true');cell.append(glyph);}
    });
  }
  el('compare').append(table);
  for(const [q,a] of [
    ['What do I keep on Free?','You can keep using your trade journal, loss limits, cooldowns, and pre-trade checklist. You can also export your data or delete your account from Settings.'],
    ['Does my plan renew automatically?','No. You prepay for one period and decide whether to extend. We send reminders 7 days and 1 day before it ends.'],
    ['What happens if I don’t extend?','After the 3-day grace period, the account returns to Free. You keep your journal and trades. Mentor spaces become read-only and their join links pause.'],
    ['How do I pay and get a receipt?','Pay in crypto on NOWPayments. Your plan unlocks once the payment is confirmed. See Payments & receipts here for your invoice and PDF.'],
    ['Can I cancel or get a refund?','You can cancel an unpaid checkout. If you already sent funds, check its status or contact support before trying again. See the payment terms for the refund policy.'],
    ['Do my students pay?','No. Your Mentor plan covers up to '+SPONSORED_SEATS+' student seats. A student joins free with your invite, and the seat lasts while they stay in your space and your plan is active. It covers the space only, so it does not make their account Pro.'],
    ['Why does Mentor require verification?','Mentor adds private teaching spaces. Verification is required before you can buy it or create a space.'],
  ]){
    const details=node('details','','bill-faq');details.append(node('summary',q),node('p',a));el('faq').append(details);
  }
  const legal=node('a','Payment, cancellation, and refund terms');legal.href='/terms';el('faq').append(legal);
  for(const tool of data.tools){const row=node('div','','bill-usage-row'),meter=node('progress');meter.max=tool.limit??Math.max(1,tool.used);meter.value=tool.used;const reset=formatResetCountdown(tool.resetsAt);row.append(node('span',tool.name+(reset?' · '+reset:'')),node('strong',tool.limit===null?tool.used+' used, no limit':tool.used+' of '+tool.limit),meter);el('usage').append(row);}
  el('usage').append(node('p','Reset times vary by tool. Use the countdown beside each limit.','bill-usage-note'));
  const form=node('form','','ws-form');for(const [name,label] of [['billing_name','Name on invoice'],['gstin','GSTIN (optional)'],['address','Billing address']]){const field=node('label',label),input=node('input');input.name=name;input.value=data.profile[name]??'';input.required=name==='billing_name';field.append(input);form.append(field);}
  const save=node('button','Save details','btn btn-secondary');form.append(node('p','Invoices are sent to '+data.profile.email),save);el('profile').append(form);
  form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{await request('/api/billing/profile','PUT',Object.fromEntries(new FormData(form)));note('Invoice details saved.');}catch(err){warn(err.message);}finally{save.disabled=false;}};
  function renderComplimentaryAccess(){
    const grants=Array.isArray(data.complimentaryAccess)?data.complimentaryAccess:[];
    const pane=el('complimentary');
    const summary=node('p','Access granted by Ledgerline. You weren’t charged and no invoice was issued.','bill-payment-empty');
    const list=node('ul','','bill-invoice-list');
    for(const grant of grants){
      const entry=node('li','','bill-invoice');
      const identity=node('div','','bill-invoice-identity');
      identity.append(node('strong',(labels[grant.plan]??'Subscription')+' · Complimentary'),
        node('small','Granted '+formatDate(grant.grantedAt)));
      entry.append(identity,node('small',grant.activeUntil?'Access granted through '+formatDate(grant.activeUntil):'Expiry not recorded'));
      list.append(entry);
    }
    pane.replaceChildren(summary, grants.length?list:node('p','No complimentary access grants yet.','bill-payment-empty'));
    if(grants.length)paginate(list,'Complimentary access',5);
  }
  renderComplimentaryAccess();
  const invoiceList=node('ul','','bill-invoice-list');
  const empty=node('p','No payments yet. Receipts appear here after a payment is confirmed.','bill-payment-empty');
  const downloadFeedback=node('p','','bill-feedback');
  downloadFeedback.setAttribute('role','status');
  el('invoices').append(invoiceList,empty,downloadFeedback);
  function renderPayments(){
    invoiceList.replaceChildren(...data.payments.map(row=>{
      const entry=node('li','','bill-invoice');
      const identity=node('div','','bill-invoice-identity');
      const status=row.refunded?'refunded':row.payment_state;
      const label=Object.hasOwn(paymentLabels,status)?paymentLabels[status]:'Status unavailable';
      identity.append(node('strong',(labels[row.plan]??'Subscription')+' · '+periodLabel(row.months)),node('small',formatDate(row.created_at)+(row.discounted?' · 30% off':'')+(row.invoice_id?' · '+receiptNumber(row.invoice_id):'')));
      const amounts=node('div','','bill-invoice-amount');
      const badge=node('span',label,'bill-payment-badge');
      badge.dataset.state=Object.hasOwn(paymentLabels,status)?status:'unknown';
      amounts.append(node('span',cents(row.price_usd_cents,'USD'),'bill-payment-total'),badge);
      entry.append(identity,amounts);
      if(row.invoice_id){
        const actions=node('div','','bill-receipt-actions');
        const view=button('View receipt',()=>receiptSheet(row,{request,onClose:()=>view.focus({preventScroll:true})}));
        view.setAttribute('aria-label','View receipt '+receiptNumber(row.invoice_id));
        const download=button('Download PDF',async()=>{
          renderBillingFeedback(downloadFeedback);
          download.disabled=true;
          try{await downloadReceipt(request,row,message=>{renderBillingFeedback(downloadFeedback,message||'Couldn’t download the receipt. Try again.','warning');});}
          finally{download.disabled=false;}
        });
        download.setAttribute('aria-label','Download PDF for receipt '+receiptNumber(row.invoice_id));
        actions.append(view,download);
        entry.append(actions);
      }
      return entry;
    }));
    empty.hidden=data.payments.length>0;
    paginate(invoiceList,'Payments',5);
  }
  function replacePayments(payments){
    if(JSON.stringify(data.payments)===JSON.stringify(payments))return;
    data.payments=payments;
    renderPayments();
  }
  function updatePaymentState(id,payment_state){
    replacePayments(data.payments.map(row=>row.id===String(id)?{...row,payment_state}:row));
    // The checkout may have been created after the current history was loaded.
    void refreshPlan(true);
  }
  renderPayments();
  if(data.current!=='free'&&data.activeUntil&&Date.parse(data.activeUntil)<=Date.now()&&!saved)warn('Your prepaid period ended. Extend during the 3-day grace period to keep paid access.');
  let checking = false;
  if(saved)restore(saved);else {paint();if(sheet.isOpen())openPayment(false);}
  async function refreshPlan(allowWhileOpen=false) {
    if (checking || document.hidden || busy || (!allowWhileOpen && payment.open) || !page.isConnected) return;
    checking = true;
    try {
      const latest = await request('/api/billing/overview', 'GET');
      if (signal?.aborted || busy || !page.isConnected) return;
      if (Array.isArray(latest.payments)) replacePayments(latest.payments);
      if (Array.isArray(latest.complimentaryAccess) && JSON.stringify(latest.complimentaryAccess)!==JSON.stringify(data.complimentaryAccess)) {
        data.complimentaryAccess=latest.complimentaryAccess;
        renderComplimentaryAccess();
      }
      if (!payment.open && (latest.current !== data.current || latest.activeUntil !== data.activeUntil)) {
        announcePlan(latest.current,latest.activeUntil);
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
