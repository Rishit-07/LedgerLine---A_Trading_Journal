import './panel.css';
import { createFileUpload } from '../../components/file-upload.js';
import { createTradeProgress } from './progress.js';
import { createMt5Wizard } from './mt5-wizard.js';
import { readMetaTraderReport } from './report-file.js';

const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,cls,onclick)=>{const b=el('button',text,'btn '+cls);b.type='button';b.onclick=onclick;return b;};

export const metatraderMarkup='<p>Sync closed trades automatically or import a saved MetaTrader report.</p><div data-mt></div>';

export function bindMetaTrader(root,request){
  const host=root.querySelector('[data-mt]');
  let state=null,secret='', mutation=0, saving=0, reportBusy=false;
  const reportMotion=createTradeProgress(), liveMotion=createTradeProgress();
  const seenLive=new Set();
  let liveStatusMount, liveStatusSignature='', liveUpdate=0, liveRolling=false;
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
    const card=el('section',undefined,'n-out mt-card'),meter=el('p',undefined,'mt-meter');
    card.append(el('h3','Import a report'));
    card.append(el('p','In MetaTrader open History (MT5) or Account History (MT4), right-click, choose a report, and save it as HTML or CSV. Trades need a stop loss so R can be worked out.'));
    const zone=el('select');zone.className='n-in';zone.setAttribute('aria-label','Platform time zone');
    const offsets=[];for(let h=-12;h<=14;h++)offsets.push(h*60);for(const m of [210,270,330,345,570])offsets.push(m);offsets.sort((a,b)=>a-b);
    for(const m of offsets){const sign=m<0?'−':'+',abs=Math.abs(m),o=el('option',m===0?'UTC (times are already UTC)':`UTC${sign}${Math.floor(abs/60)}${abs%60?':'+String(abs%60).padStart(2,'0'):''}`);o.value=String(m);if(m===0)o.selected=true;zone.append(o);}
    const zoneLabel=el('label',undefined,'mt-zone');zoneLabel.append(el('span','Your broker’s time zone'),zone,el('small','Reports show your broker’s server time, which is often UTC+2 (UTC+3 in summer). Pick it so your trades land on the right hours and days. If you do not know, the clock in MetaTrader’s Market Watch shows it, or ask your broker.'));
    if(state.limit!==null){
      meter.textContent=`${state.used} of ${state.limit} free imports used this month`;
      const bar=el('span',undefined,'mt-bar'),fill=el('i');fill.style.width=Math.min(100,state.used/state.limit*100)+'%';bar.append(fill);card.append(meter,bar);
    }else card.append(el('p','No monthly limit on your plan.','mt-meter'));
    const file=el('input');file.type='file';file.accept='.html,.htm,.csv,.txt';file.setAttribute('aria-label','MetaTrader report file');
    const uploader=createFileUpload({input:file,label:'MetaTrader report file',accept:'.html,.htm,.csv,.txt',maxSize:1_500_000,maxFiles:1});
    const out=el('p',undefined,'mt-result');out.setAttribute('role','status');
    const go=btn('Import report','btn-primary',async()=>{
      if(reportBusy)return;
      if(!file.files[0]){note(out,'Choose a report file first.');return;}
      if(file.files[0].size>1_500_000){note(out,'That file is too large. Export a shorter date range.');return;}
      go.classList.add('is-loading');go.disabled=true;note(out,'');
      mutation++;saving++;reportBusy=true;
      reportMotion.reset();
      reportMotion.setStatus('Reading your MetaTrader report', 'busy');
      try{
        const r=await request('/api/metatrader','POST',{action:'import',text:await readMetaTraderReport(file.files[0]),offsetMinutes:Number(zone.value)});
        state=r;paint();
        const done=host.querySelector('.mt-result');
        done.textContent=`${r.imported} imported, ${r.duplicates} already in your journal, ${r.skippedCount} skipped.`+(r.limited?` ${r.limited} more are waiting on Pro.`:'');
        if(r.skipped?.length){const list=el('ul',undefined,'mt-skips');for(const s of r.skipped.slice(0,5))list.append(el('li',s.reason));done.append(list);}
        if(r.limited)done.after(upgrade('Your free limit is reached. Pro removes it.'));
        if(r.imported>0 && r.recentTrades?.length){
          reportMotion.setStatus('Adding closed trades to your journal', 'busy');
          await reportMotion.addRows(r.recentTrades);
        }
        if(host.isConnected) reportMotion.setStatus(r.imported>0?'Import complete':'No new trades imported',r.imported>0?'done':'idle');
      }catch(e){reportMotion.reset();note(out,e.message);go.classList.remove('is-loading');go.disabled=false;}
      finally{
        saving--;reportBusy=false;
        const button=host.querySelector('[data-mt-import]');
        if(button)button.disabled=false;
        poll();
      }
    });
    go.dataset.mtImport='';go.disabled=reportBusy;
    card.append(zoneLabel,uploader.root,go,reportMotion.element,out);return card;
  }
  const upgrade=(text)=>{const box=el('div',undefined,'mt-lock');const a=el('a','See plans','btn btn-primary');a.href='/subscriptions?from=reports';box.append(el('p',text),a);return box;};

  function guideCard(){
    const guide=el('details',undefined,'n-out mt-card mt-guide');
    const support=el('summary','Watch the MT5 setup guide');
    const video=document.createElement('video');video.className='mt-video';video.controls=true;video.preload='none';video.poster='/metatrader/how-it-works.jpg?v=mt5-pairing';video.playsInline=true;
    video.setAttribute('aria-label','Illustrated MT5 setup guide, about 45 seconds, with on-screen captions');
    const source=document.createElement('source');source.src='/metatrader/how-it-works.mp4?v=mt5-pairing';source.type='video/mp4';
    video.append(source,el('p','Your browser cannot play this video. The setup steps are in Connect MT5 above.'));
    guide.append(support,video,el('p','About 45 seconds. Illustrated steps with on-screen captions, not a recording of MT5.','mt-note'));
    return guide;
  }

  const SEEN_MS=10*60_000;
  const connected=(l)=>l.lastSeenAt&&Date.now()-new Date(l.lastSeenAt).getTime()<SEEN_MS;
  const copyButton=(label,text)=>{const b=btn(label,'btn-secondary',async()=>{try{await navigator.clipboard.writeText(text);b.textContent='Copied';}catch{b.textContent='Select and copy it';}setTimeout(()=>{b.textContent=label;},2000);});return b;};
  const step=(n,title,...body)=>{const li=el('li',undefined,'mt-step');li.append(el('span',String(n),'mt-n n-in'));const box=el('div');box.append(el('h4',title),...body);li.append(box);return li;};

  function liveCard(){
    const card=el('section',undefined,'n-out mt-card');
    if(!state.live){
      card.append(el('h3','Live sync'),upgrade('Live sync is included with an active Pro or Mentor plan.'));
      wizard.update([],false);
      return card;
    }
    wizard.update(state.links,state.pairingAvailable===true);
    const manual=el('details',undefined,'mt-faq mt-manual');
    manual.append(el('summary','Manual setup (MT4 or older MT5 bridge)'));
    const origin=new URL(apiUrl).origin;
    const steps=el('ol',undefined,'mt-steps');

    const dl=el('div',undefined,'mt-actions');
    for(const [label,file] of [['Download MT5 script','LedgerlineBridge.mq5'],['Download MT4 script','LedgerlineBridge.mq4']]){const a=el('a',label,'btn btn-secondary');a.href='/metatrader/'+file;a.download=file;dl.append(a);}
    steps.append(step(1,'Add the script to MetaTrader',el('p','In MetaTrader choose File, Open Data Folder. Put the file in MQL5/Experts (MT5) or MQL4/Experts (MT4), then restart MetaTrader.'),dl));

    const addr=el('div',undefined,'mt-actions');addr.append(el('code',origin,'mt-code'),copyButton('Copy site address',origin));
    steps.append(step(2,'Let MetaTrader reach Ledgerline',el('p','Open Tools, Options, Expert Advisors. Tick Allow WebRequest for listed URL and add this address. MetaTrader blocks the connection until you do.'),addr));

    const name=el('input');name.className='n-in';name.placeholder='Name, like My MT5';name.maxLength=40;name.setAttribute('aria-label','Connection name');
    const kind=el('select');kind.className='n-in';kind.setAttribute('aria-label','Platform');for(const [v,t] of [['mt5','MetaTrader 5'],['mt4','MetaTrader 4']]){const o=el('option',t);o.value=v;kind.append(o);}
    const out=el('p',undefined,'mt-result');out.setAttribute('role','status');
    const make=btn('Create connection','btn-primary',async()=>{
      make.classList.add('is-loading');make.disabled=true;
      mutation++;saving++;
      try{const r=await request('/api/metatrader','POST',{action:'link',label:name.value,platform:kind.value});secret=r.token;state=r;polls=0;paint();host.querySelector('.mt-manual').open=true;}
      catch(e){note(out,e.message);make.classList.remove('is-loading');make.disabled=false;}
      finally{saving--;poll();}
    });
    const row=el('div',undefined,'mt-actions');row.append(name,kind,make);
    const endpoint=el('div',undefined,'mt-actions');endpoint.append(el('code',apiUrl,'mt-code'),copyButton('Copy bridge URL',apiUrl));
    const three=[el('p','Create a connection. Attach the bridge to a chart. In its Inputs, paste the token into Token and this full sync URL into LedgerlineUrl.'),endpoint];
    if(secret){
      const box=el('div',undefined,'mt-token');
      box.append(el('p','Copy this token now. It is shown once and Ledgerline keeps only a fingerprint.'),el('code',secret),copyButton('Copy token',secret));three.push(box);
    }
    three.push(row,out);steps.append(step(3,'Create your connection',...three));

    manual.append(steps);
    liveStatusMount=el('div');
    liveStatusSignature='';
    const check=btn('Refresh connections','btn-secondary',async()=>{
      check.disabled=true;
      try{await refresh(true);}finally{check.disabled=false;poll();}
    });
    const head=el('div',undefined,'mt-card-head');head.append(el('h3','Terminal connections'),check);
    card.append(head,liveStatusMount,liveMotion.element,manual);renderTerminals();return card;
  }

  function renderTerminals(){
    if(!liveStatusMount)return;
    const sig=JSON.stringify(state.links.map(l=>[l.id,l.label,l.platform,l.lastSeenAt,l.pairedAt,l.firstTradeImportedAt,Boolean(connected(l))]));
    if(sig===liveStatusSignature)return;
    liveStatusSignature=sig;
    const list=el('ul',undefined,'mt-links');
    const status=el('p',undefined,'mt-result');status.setAttribute('role','status');
    for(const l of state.links){
      const li=el('li'),ok=connected(l);
      const when=ok?'Terminal connected':l.lastSeenAt?'Last seen '+new Date(l.lastSeenAt).toLocaleString()+'. Is MetaTrader open with the script on a chart?':'Waiting for the script to connect.';
      const chip=el('span',ok?'Connected':l.lastSeenAt?'Not seen lately':'Waiting','mt-chip'+(ok?' is-ok':''));
      const text=el('span');text.append(el('strong',`${l.label} (${l.platform.toUpperCase()})`),el('br'),el('small',when));
      if(l.pairedAt)text.append(el('br'),el('small',l.firstTradeImportedAt?'First trade imported':'First trade not imported yet'));
      const left=el('span',undefined,'mt-left');left.append(chip,text);
      const disconnect=btn('Disconnect','btn-danger',async()=>{
        mutation++;saving++;disconnect.disabled=true;
        try{state=await request('/api/metatrader','POST',{action:'revoke',id:l.id});secret='';wizard.disconnected(l.id);liveUpdate++;liveRolling=false;liveMotion.reset();paint();}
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
    if(rows.length){
      const update=++liveUpdate;liveRolling=true;
      liveMotion.setStatus('Syncing closed trades', 'busy');
      void liveMotion.addRows(rows).then(()=>{
        if(update===liveUpdate){liveRolling=false;if(host.isConnected)liveMotion.setStatus('Closed trades synced', 'done');}
      });
    }else if(!liveRolling&&manual&&!wizard.waiting()){
      if(connectedLinks(next.links))liveMotion.setStatus('MetaTrader is connected', 'done');
      else if(next.links.length)liveMotion.setStatus('No terminal check-in yet. Keep MetaTrader open with the bridge attached to a chart.','idle');
      else liveMotion.setStatus('No terminal connected yet','idle');
    }
  }
  async function refresh(manual=false,fromWizard=false){
    if(refreshing||saving)return;
    refreshing=true;
    const version=mutation;
    try{
      const next=await request('/api/metatrader','GET');
      if(version!==mutation||!host.isConnected)return;
      if(next.live!==state.live){state=next;liveUpdate++;liveRolling=false;liveMotion.reset();paint();return;}
      state=next;
      wizard.update(next.links,next.pairingAvailable===true);
      renderTerminals();applyLiveProgress(next,manual&&!fromWizard);
      const meter=host.querySelector('.mt-meter'), fill=host.querySelector('.mt-bar i');
      if(meter&&fill&&next.limit!==null){
        meter.textContent=`${next.used} of ${next.limit} free imports used this month`;
        fill.style.width=Math.min(100,next.used/next.limit*100)+'%';
      }
    }catch(e){
      if(manual&&version===mutation&&host.isConnected){
        if(fromWizard)throw e;
        liveMotion.setStatus(e.message||'Could not check MetaTrader. Try again.', 'idle');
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
    host.replaceChildren(...sections,importCard(),guideCard());
    poll();
  }
  void load();
}
