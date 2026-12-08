import { copyText } from '../../components/button-feedback.js';
import './panel.css';
import { createFileUpload } from '../../components/file-upload.js';
import { createImportMotion } from './import-motion.js';
import { createMt5Wizard } from './mt5-wizard.js';
import { createReportOnlyView } from './report-only.js';
import { readMetaTraderReport } from './report-file.js';
import { makeReportReview } from './report-review.js';
import { importMetaTraderReports, reviewMetaTraderReports, reportBatchSummary, reportRecoveryHint, MAX_REPORT_BYTES, MAX_REPORT_FILES } from './report-batch.js';
import { afterAccountRemoval, createAccountsCard } from './accounts.js';

const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,cls,onclick)=>{const b=el('button',text,'btn '+cls);b.type='button';b.onclick=onclick;return b;};

export const metatraderMarkup='<p>Sync closed trades automatically or import a saved MetaTrader report. For a CSV from another platform, <a href="/history?csv=broker#import">open broker CSV import</a>.</p><div data-mt></div>';

export function bindMetaTrader(root,request){
  const host=root.querySelector('[data-mt]');
  let state=null,secret='', mutation=0, saving=0, reportBusy=false;
  const reportMotion=createImportMotion({screen:true}), liveMotion=createImportMotion(), legacyMotion=createImportMotion();
  const accountsUI=createAccountsCard(request,(next,change)=>{
    if(!host.isConnected)return;
    if(change||Array.isArray(next?.accounts)){
      mutation++; // discard any earlier status poll, which may still include the deleted row.
      state=change?afterAccountRemoval(state,change):{...state,...next};
      accountsUI.render(state);
      if(state.accountsAvailable&&!accountsUI.card.isConnected)reportUI?.card.after(accountsUI.card);
    }
  });
  const seenLive=new Set();
  let liveStatusMount, reportUI, liveStatusSignature='', terminalNotice='', pendingLegacy;
  const apiUrl=location.origin+'/api/metatrader/ingest';
  const wizard=createMt5Wizard({
    async requestCode() {
      mutation++;saving++;
      try {
        const pairing=await request('/api/metatrader','POST',{action:'pair_code'});
        polls=0;
        return pairing;
      } finally {
        saving--;
        // The wizard stores the returned code after this promise resolves.
        if(host.isConnected) setTimeout(poll,0);
      }
    },
    async checkNow() {
      try { await refresh(true,true); }
      finally { poll(); }
    },
  });

  async function load(){
    try{state=await request('/api/metatrader','GET');}catch(e){host.replaceChildren(el('p',e.message,'mt-note'));return;}
    for(const t of state.recentLiveTrades || []) seenLive.add(t.id);
    paint();
  }
  const note=(p,text)=>{p.textContent=text;};

  function importCard(){
    const card=el('section',undefined,'n-out mt-broker-card'),meter=el('p',undefined,'mt-meter');
    card.append(el('h3','Import reports (no connection needed)'));
    card.append(el('p','Upload an MT5 or MT4 Positions report (HTML or CSV), or an MT5 deals CSV with Account, Deal ID and Position ID. Include opening and closing deals. Select up to 5 reports.'));
    const bar=el('span',undefined,'mt-broker-bar'),fill=el('i');
    bar.setAttribute('aria-hidden','true');
    bar.append(fill);card.append(meter,bar);
    const file=el('input');file.type='file';file.setAttribute('aria-label','MetaTrader report files');
    let selected=[], revision=0, go, view, recheck;
    const syncActions=()=>{if(go)go.disabled=reportBusy||!review.canSubmit();if(view)view.disabled=reportBusy||selected.length!==1;};
    const review=makeReportReview({el,changed:syncActions});
    const preview=createReportOnlyView();
    view=btn('View report only','btn-secondary',async()=>{
      if(reportBusy) return;
      if(!selected.length){preview.showMessage('Choose a report file first.');return;}
      if(selected.length!==1){preview.showMessage('Select just one report to view it on its own.');return;}
      const [chosen]=selected;
      reportBusy=true;view.disabled=true;go.disabled=true;uploader.root.inert=true;
      preview.showMessage('Reading the selected report…');
      try{
        const text=await readMetaTraderReport(chosen);
        const result=await request('/api/metatrader','POST',{action:'preview',text});
        preview.showReport(chosen.name,result);
      }catch(e){
        preview.showMessage(e.message||'Could not read this report. Try exporting it again.');
      }finally{
        reportBusy=false;syncActions();uploader.root.inert=false;
      }
    });
    function checkSelectedReports() {
      const files = selected.slice();
      const version=++revision, current=()=>version===revision&&host.isConnected;
      if (recheck) recheck.hidden = true;
      review.reset(!!files.length,!!files.length);
      if(files.length) void reviewMetaTraderReports(files,body=>request('/api/metatrader','POST',body),current)
        .then(results=>{
          if (current()) {
            review.show(results);
            recheck.hidden = !results.some(item => item.recoverable);
          }
        });
    }
    const uploader=createFileUpload({
      input:file,label:'MetaTrader report files',accept:'.html,.htm,.csv,.txt',
      maxSize:MAX_REPORT_BYTES,maxFiles:MAX_REPORT_FILES,multiple:true,
      onFilesChange(files){
        selected=files;preview.clear();
        if(!reportBusy)reportMotion.reset();
        checkSelectedReports();
      },
    });
    const out=el('p',undefined,'mt-result');out.setAttribute('role','status');out.setAttribute('aria-atomic','true');
    const details=el('div');
    go=btn('Import reports','btn-primary',async()=>{
      if(reportBusy)return;
      if(!selected.length){note(out,'Choose one or more report files first.');return;}
      if(!review.canSubmit()){note(out,'Confirm these are your trades before importing.');return;}
      if(navigator.onLine === false){note(out,'You’re offline. Your reports are still selected. Reconnect and press Import reports again.');return;}
      const files=review.files(),completed=[];
      review.root.inert=true;recheck.disabled=true;
      go.classList.add('is-loading');go.disabled=true;view.disabled=true;uploader.root.inert=true;
      note(out,'');details.replaceChildren();
      mutation++;saving++;reportBusy=true;
      const motion=reportMotion.begin({rows:review.sampleRows(),trigger:go});
      try{
        const results=await importMetaTraderReports(files,null,async (body,file)=>{
          const result=await request('/api/metatrader','POST',review.payload(body,file));
          state=result;
          renderImportUsage();
          return result;
        },(current,total)=>{
          const message='Importing report '+current+' of '+total+'…';
          note(out,message);
          motion.update(current-1,total,message);
        });
        const totals={imported:0,duplicates:0,skippedCount:0,limited:0,failed:0,enriched:0};
        const recent=[],list=el('ul',undefined,'mt-import-results');
        for(const {file,result,error} of results){
          const row=el('li');
          row.append(el('strong',file.name));
          if(error){ totals.failed++;row.append(el('p',error)); }
          else {
            for(const key of ['imported','duplicates','skippedCount','limited','enriched']) totals[key]+=result[key]||0;
            row.append(el('p',result.imported+' imported, '+result.duplicates+' already in your journal, '+result.skippedCount+' skipped.'+
              (result.limited?' '+result.limited+' not imported due to your monthly limit.':'')+
              (result.withoutR?' '+result.withoutR+(result.withoutR===1?' trade was':' trades were')+' saved with R unavailable.':'')));
            if(result.statementSaved)row.append(el('p','Statement net P&L will appear automatically on Dashboard.','mt-note'));
            if(result.enriched)row.append(el('p','Added broker details to '+result.enriched+(result.enriched===1?' saved trade.':' saved trades.'),'mt-note'));
            if(result.brokerDetailsAvailable===false)row.append(el('p','Broker amounts could not be saved yet. Re-import this report after the app update; trades already saved won’t be duplicated.','mt-note'));
            const reasons=result.skippedReasons ?? [...new Set((result.skipped ?? []).map(entry=>entry.reason))].map(reason=>({reason}));
            if(reasons.length){
              const skipped=el('ul',undefined,'mt-skips');
              for(const {reason,count} of reasons.slice(0,5))skipped.append(el('li',count>1?count+' trades: '+reason:reason));
              row.append(skipped);
              const hint=reportRecoveryHint(reasons);
              if(hint)row.append(el('p',hint,'mt-note'));
            }
            if(!result.limited&&result.brokerDetailsAvailable!==false)completed.push(file);
            if(result.recentTrades?.length)recent.push(...result.recentTrades);
          }
          list.append(row);
        }
        const summary=reportBatchSummary(totals);
        note(out,summary.message);
        details.append(list);
        if(totals.imported || totals.enriched){
          const journal=el('a','Open trade journal','btn btn-secondary');
          journal.href='/journal';
          details.append(journal);
        }
        if(totals.limited)details.append(upgrade('Your free limit is reached. Pro removes it.'));
        uploader.removeFiles(completed);
        motion.update(results.length,files.length,'Reports checked');
        if(recent.length)motion.setRows(recent);
        if(totals.imported)motion.success({ title: totals.failed||totals.limited||totals.skippedCount ? 'Trades saved. Review results' : 'Trades imported',
          count:totals.imported, detail:totals.failed||totals.limited||totals.skippedCount ? 'Some rows need attention below' : 'Added to your journal' });
        else if(totals.enriched)motion.success({title:'Broker details updated',count:totals.enriched,unit:'UPDATED',detail:'No new trades added'});
        else motion.stop(summary.message);
      }catch{
        note(out,'Could not show the complete result. Check your journal before retrying.');
        motion.stop('Could not show the complete result. Check your journal before retrying.');
      }finally{
        saving--;reportBusy=false;review.root.inert=false;uploader.root.inert=false;recheck.disabled=false;syncActions();
        go.classList.remove('is-loading');
        poll();
      }
    });
    go.dataset.mtImport='';
    recheck=btn('Check selected reports again','btn-secondary',checkSelectedReports); recheck.hidden=true;
    const actions=el('div',undefined,'mt-actions');actions.append(go,view,recheck);
    const hint=el('p','To view a report without saving trades, select one file.','mt-note');
    hint.id='mt-view-report-help';view.setAttribute('aria-describedby',hint.id);
    syncActions();
    card.append(uploader.root,review.root,actions,hint,reportMotion.element,out,details,preview.element);
    return {card,meter,bar,fill};
  }
  function renderImportUsage(){
    if(!reportUI)return;
    const {meter,bar,fill}=reportUI;
    bar.hidden=state.limit===null;
    meter.textContent=state.limit===null?'No monthly limit on your plan.':
      state.used+' of '+state.limit+' free imports used this month';
    fill.style.width=state.limit ? Math.min(100,state.used/state.limit*100)+'%' : '0%';
  }

  const upgrade=(text)=>{const box=el('div',undefined,'mt-lock');const a=el('a','See plans','btn btn-primary');a.href='/subscriptions?from=reports';box.append(el('p',text),a);return box;};

  function guideCard(){
    const guide=el('details',undefined,'n-out mt-broker-card mt-guide');
    const support=el('summary','Watch the MT5 setup guide');
    const video=document.createElement('video');video.className='mt-video';video.controls=true;video.preload='none';video.playsInline=true;
    video.setAttribute('aria-label','Illustrated MT5 setup guide, about 45 seconds, with on-screen captions');
    video.append(el('p','Your browser cannot play this video. The setup steps are in Connect MT5 above.'));
    function loadGuide(){
      if(!guide.open)return;
      guide.removeEventListener('toggle',loadGuide);
      video.poster='/metatrader/how-it-works.jpg?v=mt5-illustrated-v2';
      const source=document.createElement('source');source.src='/metatrader/how-it-works.mp4?v=mt5-illustrated-v2';source.type='video/mp4';
      video.prepend(source);
    }
    guide.addEventListener('toggle',loadGuide);
    guide.append(support,video,el('p','About 45 seconds. Animated illustration of the steps with on-screen captions, not a recording of MT5.','mt-note'));
    return guide;
  }

  const SEEN_MS=10*60_000;
  const connected=(l)=>l.lastSeenAt&&Date.now()-new Date(l.lastSeenAt).getTime()<SEEN_MS;
  const copyButton=(label,text)=>{const b=btn(label,'btn-secondary',async()=>{if(!(await copyText(text,b))){b.textContent='Select and copy it';setTimeout(()=>{b.textContent=label;},2000);}});return b;};
  const step=(n,title,...body)=>{const li=el('li',undefined,'mt-broker-step');li.append(el('span',String(n),'mt-n n-in'));const box=el('div');box.append(el('h4',title),...body);li.append(box);return li;};

  function liveCard(){
    const card=el('section',undefined,'n-out mt-broker-card');
    if(!state.live){
      card.append(el('h3','Live sync'),upgrade('Live sync is included with an active Pro or Mentor plan.'));
      wizard.update([],false);
      return card;
    }
    wizard.update(state.links,state.pairingAvailable===true);
    const manual=el('details',undefined,'mt-faq mt-manual');
    manual.append(
      el('summary','Older setup: MT4 or legacy MT5 bridge'),
      el('p','For a new MT5 connection, use Connect MT5 above instead.','mt-note'),
    );
    const origin=new URL(apiUrl).origin;
    const steps=el('ol',undefined,'mt-broker-steps');

    const dl=el('div',undefined,'mt-actions');
    for(const [label,file] of [['Download MT5 source','LedgerlineBridge.mq5'],['Download MT4 source','LedgerlineBridge.mq4']]){const a=el('a',label,'btn btn-secondary');a.href='/metatrader/'+file+(file.endsWith('.mq5')?'?v=1.01':'');a.download=file;dl.append(a);}
    steps.append(step(1,'Add the script to MetaTrader',el('p','In MetaTrader choose File, Open Data Folder. Save the source in MQL5/Experts (MT5) or MQL4/Experts (MT4). Open it in MetaEditor and press F7 to compile.'),dl));

    const addr=el('div',undefined,'mt-actions');addr.append(el('code',origin,'mt-code'),copyButton('Copy site address',origin));
    steps.append(step(2,'Let MetaTrader reach Ledgerline',el('p','Go to Tools → Options → Expert Advisors. Turn on Allow WebRequest for listed URL, add this site address, and select OK. Leave the global trading settings as they are.'),addr));

    const name=el('input');name.className='n-in';name.placeholder='Name, like My MT5';name.maxLength=40;name.setAttribute('aria-label','Connection name');
    const kind=el('select');kind.className='n-in';kind.setAttribute('aria-label','Platform');for(const [v,t] of [['mt5','MetaTrader 5'],['mt4','MetaTrader 4']]){const o=el('option',t);o.value=v;kind.append(o);}
    const out=el('p',undefined,'mt-result');out.setAttribute('role','status');
    const make=btn('Create connection','btn-primary',async()=>{
      const platform=kind.value==='mt4'?'MetaTrader 4':'MetaTrader 5';
      const motion=legacyMotion.begin({label:'Awaiting terminal',title:platform,trigger:make,stream:false});
      make.classList.add('is-loading');make.disabled=true;
      mutation++;saving++;
      try{
        const r=await request('/api/metatrader','POST',{action:'link',label:name.value,platform:kind.value});
        if(!host.isConnected)return;
        pendingLegacy=r.linkId ? {id:r.linkId,motion,platform} : undefined;
        if(!pendingLegacy)motion.stop();
        secret=r.token;state=r;polls=0;paint();host.querySelector('.mt-manual').open=true;
      }
      catch(e){motion.stop();note(out,e.message);make.classList.remove('is-loading');make.disabled=false;}
      finally{saving--;poll();}
    });
    const row=el('div',undefined,'mt-actions');row.append(name,kind,make);
    const endpoint=el('div',undefined,'mt-actions');endpoint.append(el('code',apiUrl,'mt-code'),copyButton('Copy bridge URL',apiUrl));
    const three=[el('p','Create a connection and select the matching platform. Attach the compiled Expert Advisor to a chart. In Common, leave trading, Signals modification, and DLL imports off for this bridge if shown. In Inputs, paste the token into Token, check LedgerlineUrl matches this full sync URL, then select OK. If you see Waiting, check MT5’s Experts tab for the error.'),endpoint];
    if(secret){
      const box=el('div',undefined,'mt-token');
      box.append(el('p','Copy this token now. It is shown once and Ledgerline keeps only a fingerprint.'),el('code',secret),copyButton('Copy token',secret));three.push(box);
    }
    three.push(row,out,legacyMotion.element);steps.append(step(3,'Create your connection',...three));

    manual.append(steps);
    liveStatusMount=el('div');
    liveStatusSignature='';
    const check=btn('Refresh connections','btn-secondary',async()=>{
      check.disabled=true;
      try{await refresh(true);}finally{check.disabled=false;poll();}
    });
    const head=el('div',undefined,'mt-card-head');head.append(el('h3','Linked terminals'),check);
    card.append(head,el('p','Disconnecting stops future sync from that terminal. Trades already saved in your journal stay there, including report imports.'),liveStatusMount,liveMotion.element,manual);renderTerminals();return card;
  }

  function renderTerminals(){
    if(!liveStatusMount)return;
    const sig=JSON.stringify(state.links.map(l=>[l.id,l.label,l.platform,l.lastSeenAt,l.pairedAt,l.firstTradeImportedAt,Boolean(connected(l))]));
    if(sig===liveStatusSignature)return;
    liveStatusSignature=sig;
    const list=el('ul',undefined,'mt-links');
    const status=el('p',terminalNotice,'mt-result');status.setAttribute('role','status');
    for(const l of state.links){
      const li=el('li'),ok=connected(l);
      const when=ok?'Terminal connected':l.lastSeenAt?'Last seen '+new Date(l.lastSeenAt).toLocaleString()+'. Is MetaTrader open with the script on a chart?':'Waiting for the script to connect.';
      const chip=el('span',ok?'Connected':l.lastSeenAt?'Not seen lately':'Waiting','mt-chip'+(ok?' is-ok':''));
      const text=el('span');text.append(el('strong',`${l.label} (${l.platform.toUpperCase()})`),el('br'),el('small',when));
      if(l.pairedAt)text.append(el('br'),el('small',l.firstTradeImportedAt?'First trade imported':'First trade not imported yet'));
      const left=el('span',undefined,'mt-left');left.append(chip,text);
      const disconnect=btn('Disconnect','btn-danger',async()=>{
        const alsoDelete=l.trades>0&&confirm('Disconnect “'+l.label+'”.\n\nPress OK to also delete the '+l.trades+' trades this connection brought in (their journal notes go too). Press Cancel to disconnect and keep them.');
        mutation++;saving++;disconnect.disabled=true;
        try{state=await request('/api/metatrader','POST',{action:'revoke',id:l.id,...(alsoDelete?{deleteTrades:true}:{})});terminalNotice='Terminal disconnected. Saved trades are still in your journal.';secret='';wizard.disconnected(l.id);if(String(pendingLegacy?.id)===String(l.id)){pendingLegacy?.motion.stop();pendingLegacy=undefined;}liveMotion.reset();paint();}
        catch(e){note(status,e.message);disconnect.disabled=false;}
        finally{saving--;poll();}
      });
      li.append(left,disconnect);list.append(li);
    }
    if(!state.links.length)list.append(el('li','No terminal connected yet.'));
    liveStatusMount.replaceChildren(list,status);
  }

  let pollTimer=0,polls=0,refreshing=false;
  const connectedLinks=links=>links.some(connected);
  function applyLiveProgress(next,manual){
    const rows=(next.recentLiveTrades||[]).filter(t=>!seenLive.has(t.id));
    for(const t of next.recentLiveTrades||[])seenLive.add(t.id);
    // Keep a bounded history, even with an unusually busy terminal.
    while(seenLive.size>80)seenLive.delete(seenLive.values().next().value);
    if(pendingLegacy){
      const link=next.links.find(link=>String(link.id)===String(pendingLegacy.id));
      if(link&&connected(link)){
        const {motion,platform}=pendingLegacy;pendingLegacy=undefined;
        motion.success({title:platform+' connected',detail:'Your terminal checked in with LedgerLine.',label:'CONNECTION RECEIPT'});
      }else if(!link){pendingLegacy.motion.stop();pendingLegacy=undefined;}
    }
    if(rows.length){
      const motion=liveMotion.begin({rows,title:'Synced trades',label:'Closed trades received'});
      motion.success({title:'Closed trades synced',detail:rows.length===1 ? '1 recent trade received' : rows.length+' recent trades received'});
    }else if(manual&&!wizard.waiting()){
      const motion=liveMotion.begin({label:'Checking connections',stream:false});
      motion.stop(connectedLinks(next.links)?'MetaTrader is connected':next.links.length
        ? 'No terminal check-in yet. Keep MetaTrader open with the bridge attached to a chart.' : 'No terminal connected yet');
    }
  }
  async function refresh(manual=false,fromWizard=false){
    if(refreshing||saving)return;
    refreshing=true;
    const version=mutation;
    try{
      const next=await request('/api/metatrader','GET');
      if(version!==mutation||!host.isConnected)return;
      if(next.live!==state.live){state=next;liveMotion.reset();legacyMotion.reset();pendingLegacy=undefined;paint();return;}
      state=next;
      wizard.update(next.links,next.pairingAvailable===true);
      renderTerminals();applyLiveProgress(next,manual&&!fromWizard);
      renderImportUsage();
    }catch(e){
      if(manual&&version===mutation&&host.isConnected){
        if(fromWizard)throw e;
        liveMotion.begin({stream:false}).stop(e.message||'Could not check MetaTrader. Try again.');
      }
    }finally{refreshing=false;}
  }
  function poll(){
    clearTimeout(pollTimer);
    if(!host.isConnected||!state?.live||(!state.links.length&&!wizard.waiting()))return;
    if(polls>=75&&!connectedLinks(state.links)&&!wizard.waiting())return;
    pollTimer=setTimeout(async()=>{
      if(!host.isConnected)return;
      if(!document.hidden&&!host.closest('[hidden]')&&!saving){
        if(!connectedLinks(state.links))polls++;
        await refresh();
      }
      poll();
    },8000);
  }

  function paint(){
    liveStatusMount=undefined;
    const live=liveCard();
    const sections=state.live?[wizard.element,live]:[live];
    reportUI??=importCard();
    renderImportUsage();
    accountsUI.render(state);
    host.replaceChildren(...sections,reportUI.card,...(state.accountsAvailable&&(state.accounts?.length||state.batches?.length)?[accountsUI.card]:[]),guideCard());
    poll();
  }
  void load();
}
