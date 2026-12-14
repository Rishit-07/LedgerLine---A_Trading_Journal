import {processingCard} from '../../components/billing-ready.js';
import {button,node,metric,drawLine} from '../../pages/workspace-ui.js';
import {fileAction} from '../../components/file-actions.js';
import {showPaymentSuccess} from '../../components/confirmation-motion.js';
import {settledPaymentSummary} from '../billing/offer.js';
import {receiptSheet} from '../billing/receipt.js';
import {upgradeGate} from './upgrade.js';
import './reports.css';
import {createWorkspaceOverflow} from '../../components/workspace-overflow.js';

const tabs={full:'Full report',patterns:'Patterns',plan:'Plan check',experiment:'Experiments',ask:'Ask your journal'};
export const reports={
  title:'AI Reports',description:'Review your trading process.',endpoint:'/api/reports',
  content:`<div class="ws-section-head"><button class="btn btn-secondary" data-pdf>Export PDF</button><div class="workspace-overflow-summary" data-periods><span></span></div></div>
    <div class="report-metrics" data-numbers></div><div><section class="n-out ws-card"><h2>Score trend</h2><canvas class="ws-chart" width="800" height="240" data-trend aria-label="Daily process score"></canvas><p data-trend-note></p><h3>Top mistakes</h3><div data-mistakes></div></section></div>
    <section class="n-out ws-card report-ai"><div class="ws-section-head"><h2>AI review</h2><div class="workspace-overflow-summary" data-ai-tabs><span></span></div></div><div class="ws-stack" data-review></div></section>
    <section class="n-out ws-card"><h2>Past reviews</h2><div class="ws-stack" data-past></div></section>`,
  async bind(page,{data,request}){
    let period='week',tab='full',version=0,busy=false,visibleResult;
    const el=k=>page.querySelector('[data-'+k+']'),review=el('review');
    fileAction(el('pdf'));el('pdf').onclick=()=>window.print();
    function renderReport(record){
      const box=node('article','','n-in ws-list-card');
      box.append(node('small',record.fallback?'The AI didn’t finish. This is a journal summary, not a saved AI report. No review credit used.':'AI-written, can be wrong'),node('h3',record.output.summary));
      for(const obs of record.output.observations){
        const row=node('div');row.append(node('p',obs.text+' · '+obs.value));const refs=node('details');refs.append(node('summary','View cited trades ('+obs.trade_ids.length+')'));
        for(const id of obs.trade_ids){const a=node('a','Trade '+id);a.href='/journal?tradeId='+encodeURIComponent(id);refs.append(' ',a);}
        if(obs.trade_ids.length)row.append(refs);box.append(row);
      }
      box.append(node('p',record.output.focus));return box;
    }
    async function load(next=period){
      const seq=++version;
      const fresh=await request('/api/reports?period='+next,'GET');
      if(seq!==version)return;
      data=fresh;period=next;paint();
    }
    function fail(err){
      const status=node('p',['TimeoutError','AbortError'].includes(err.name)
        ? 'The report request timed out. Try again or open a past review below.'
        : err.message||'Could not load this review. Try again.');
      status.setAttribute('role','status');review.append(status);
    }
    async function generate(kind,regenerate=false,question='',mistake=''){
      if(busy)return;
      busy=true;visibleResult=null;paint();
      try{
        const result=await request('/api/ai/report','POST',{period,kind,regenerate,question,mistake});
        if(!page.isConnected)return;
        visibleResult={result,period,tab};
        busy=false;paint();
        // A slow refresh of counters must not hide the completed answer.
        if(result.id)void load().catch(()=>{});
      }catch(err){busy=false;paint();fail(err);}
    }
    const periodMenu=createWorkspaceOverflow('Report period',{filter:true});
    const reviewMenu=createWorkspaceOverflow('AI review type',{filter:true});
    const periodValue=el('periods').querySelector('span'),reviewValue=el('ai-tabs').querySelector('span');
    const periodButtons=['week','month'].map(key=>[key,button('This '+key,()=>{
      periodMenu.close({restore:true});
      if(key!==period)load(key).catch(fail);
    })]);
    const reviewButtons=Object.entries(tabs).map(([key,label])=>{
      const control=button(label,()=>{reviewMenu.close({restore:true});tab=key;paint();});
      const lock=node('span','','report-lock');
      lock.setAttribute('aria-hidden','true');
      control.prepend(lock);
      return {key,label,control,lock};
    });
    for(const [menu,host,controls] of [
      [periodMenu,el('periods'),periodButtons.map(([,control])=>control)],
      [reviewMenu,el('ai-tabs'),reviewButtons.map(({control})=>control)],
    ]) {
      for(const control of controls)control.classList.add('route-filter-option');
      menu.panel.append(...controls);
      host.append(menu.details);
    }

    function paint(){
      periodValue.textContent='This '+period;
      reviewValue.textContent=tabs[tab];
      periodMenu.setSelection(periodValue.textContent);
      reviewMenu.setSelection(reviewValue.textContent);
      for(const [key,control] of periodButtons){
        control.disabled=busy;
        control.setAttribute('aria-pressed',String(key===period));
      }
      const n=data.numbers;
      const tradeDays=n.tradeDays??n.days;
      const minimumNote='Need 10 closed trades across 3 different trading dates in this period. Manual, CSV and MT5 live trades all count.';
      el('numbers').replaceChildren(metric('Process score',n.score??'—',data.previous!=null&&n.score!=null?(n.score-data.previous>=0?'+':'')+(n.score-data.previous)+' vs last '+period:''),metric('Rules followed',n.adherence==null?'—':n.adherence+'%',n.checks?n.kept+' of '+n.checks+' checks':''),metric('Journal days / streak',n.days+' / '+data.streak),metric('Closed trades',n.trades,'Across '+tradeDays+' trading '+(tradeDays===1?'date':'dates')));
      drawLine(el('trend'),data.trend.map(d=>d.score));el('trend-note').textContent=data.trend.length?data.trend.map(d=>d.day+' · '+d.score).join(' / '):'No scored trades in this period.';
      el('mistakes').replaceChildren(...data.mistakes.map(m=>node('p',m.kind+' · '+m.n)));
      if(!data.mistakes.length)el('mistakes').append(node('p','No recorded mistakes this period.'));
      for(const {key,label,control,lock} of reviewButtons){
        const locked=!data.pro&&key!=='full';
        control.disabled=busy;
        control.setAttribute('aria-pressed',String(tab===key));
        lock.hidden=!locked;
        if(locked)control.setAttribute('aria-label',label+' · Pro feature');
        else control.removeAttribute('aria-label');
      }
      review.classList.remove('is-locked');review.replaceChildren();
      if(busy){const p=node('p','Reading your trade checks and journal days…','report-generating');p.setAttribute('role','status');review.append(p);}
      else if(!data.enabled){const a=node('a','Open Settings','btn btn-secondary');a.href='/settings#privacy';review.append(node('p','AI features are off'),a);}
      else if(!data.pro){
        const gate=node('div','','report-gate n-out');review.classList.add('is-locked');
        if(tab==='full'){const preview=node('div','What went well · Rule breaks · Patterns · One experiment','report-preview');preview.setAttribute('aria-hidden','true');review.append(preview);}
        review.append(gate);gate.append(node('h3','Full AI review, patterns and more'),node('p','Free includes one short AI summary a week.'),button('See Pro',()=>upgradeGate('aiReview',request)));
        if(tab==='full')gate.append(button('Read weekly summary',()=>generate('summary')));
      }else if(data.remaining===0)review.append(node('p','Monthly AI review limit reached. Your past reviews are available below.'));
      else if(n.trades<10||tradeDays<3)review.append(node('p',minimumNote));
      else{
        if(Number.isFinite(data.remaining))review.append(node('p',data.remaining+' AI '+(data.remaining===1?'review':'reviews')+' left this month.','ws-note'));
        review.append(node('p','Includes closed trades from manual entries, CSV imports and MT5 live sync in the selected period.','ws-note'));
        if(!n.checks)review.append(node('p','Imported and synced trades count as closed trades. Rule adherence and process score appear once you review them: open a trade in Trade history, tick your rule checks or add a note. Nothing here is guessed from the broker data.','ws-note'));
        const q=node('select');for(const question of ['How consistently did I follow my rules?','How many trades broke a rule?','How often did I journal?','What was my process score?'])q.append(new Option(question,question));q.setAttribute('aria-label','Question for your journal');
        if(tab==='ask')review.append(q);
        const habit=node('select');habit.setAttribute('aria-label','Recurring mistake to work on');
        if(tab==='experiment'){for(const m of data.mistakes.filter(m=>m.n>=2))habit.append(new Option(m.kind,m.kind));if(habit.length)review.append(habit);}
        if(tab==='plan'){const a=node('a','Edit tomorrow’s plan','btn btn-secondary');a.href='/plan?day=tomorrow';review.append(a);}
        review.append(button(tab==='ask'?'Ask':'Generate '+tabs[tab].toLowerCase(),()=>generate(tab,false,q.value,habit.value)));
      }
      if(!busy && visibleResult?.period===period && visibleResult.tab===tab) {
        const {result}=visibleResult;
        review.append(result.unavailable ? node('p',result.message,'ws-note') : result.insufficient_data ? node('p',minimumNote) : renderReport(result));
      }
      el('past').replaceChildren(...data.past.map(r=>{
        const d=node('details');d.append(node('summary',(tabs[r.kind]??'Weekly summary')+' · '+r.period+' · '+new Date(r.created_at).toLocaleDateString()),renderReport(r));
        if(data.enabled&&(data.pro||r.kind==='summary')&&r.period===period&&r.kind!=='ask')d.append(button('Regenerate',()=>generate(r.kind,true)));
        d.append(button('Delete',async()=>{if(!confirm('Delete this review?'))return;try{await request('/api/ai/report','DELETE',{id:r.id});await load();}catch(err){fail(err);}}));return d;
      }));
      if(!data.past.length)el('past').append(node('p','Your saved reviews will appear here.'));
      for(const x of data.experiments??[])el('past').append(node('p',x.kind+' · Seven-day experiment · '+x.baseline+' before / '+x.current+' during · '+x.status));
    }
    paint();
    const order=new URLSearchParams(location.search).get('checkout');
    if(new URLSearchParams(location.search).get('welcome')==='pro'&&data.pro&&data.enabled){history.replaceState(history.state,'','/reports');await generate('full');}
    if(order){
      const message=processingCard();message.setAttribute('role','status');review.prepend(message);
      try{
        for(let attempt=0;attempt<40&&page.isConnected;attempt++){
          const status=await request('/api/billing/status?id='+encodeURIComponent(order),'GET');
          if(['underpaid','expired','failed'].includes(status.payment_state)){
            message.textContent=status.payment_state==='underpaid'?'Payment is short. Open your hosted invoice to check the remaining amount.':'Checkout '+status.payment_state+'. Open See Pro to start a new checkout.';return;
          }
          if(status.confirmed){
            history.replaceState(history.state,'','/reports');await load();
            if(!status.reviewCredited)showPaymentSuccess({paymentId:order,summary:settledPaymentSummary(status),viewReceipt:async()=>{
              const billing=await request('/api/billing/overview','GET').catch(()=>null);
              if(!page.isConnected)return;
              const receipt=billing?.payments?.find(p=>String(p.id)===order&&p.invoice_id);
              if(receipt)receiptSheet(receipt,{request});
              else location.assign('/billing#invoices');
            }});
            if(data.pro&&data.enabled)await generate('full');return;
          }
          await new Promise(resolve=>setTimeout(resolve,3000));
        }
        message.textContent='Payment confirmation is pending. Reopen this page to check again.';
      }catch(err){message.textContent=err.message;}
    }
  }
};
