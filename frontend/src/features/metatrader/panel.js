import './panel.css';
import { createFileUpload } from '../../components/file-upload.js';
import { createTradeProgress } from './progress.js';
import { readMetaTraderReport } from './report-file.js';

const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,cls,onclick)=>{const b=el('button',text,'btn '+cls);b.type='button';b.onclick=onclick;return b;};

export const metatraderMarkup='<p>Bring your MetaTrader 4 or 5 trades into the journal. Ledgerline only ever reads closed trades. It never places or changes an order, and it never asks for a broker password.</p><div data-mt></div>';

export function bindMetaTrader(root,request){
  const host=root.querySelector('[data-mt]');
  let state=null,secret='', mutation=0, saving=0, reportBusy=false;
  const reportMotion=createTradeProgress(), liveMotion=createTradeProgress();
  const seenLive=new Set();
  let liveStatusMount, liveStatusSignature='', liveUpdate=0, liveRolling=false;
  const apiUrl=location.origin+'/api/metatrader/ingest';

  async function load(){
    try{state=await request('/api/metatrader','GET');}catch(e){host.replaceChildren(el('p',e.message,'mt-note'));return;}
    for(const t of state.recentLiveTrades || []) seenLive.add(t.id);
    paint();
    if(state.links.some(l=>!l.lastSeenAt)) liveMotion.setStatus('Waiting for your MetaTrader bridge', 'busy');
  }
  const note=(p,text)=>{p.textContent=text;};

  function importCard(){
    const card=el('section',undefined,'n-out mt-card'),meter=el('p',undefined,'mt-meter');
    card.append(el('h3','Import a report'));
    card.append(el('p','In MetaTrader open History (MT5) or Account History (MT4), right-click, and save the history report as HTML. A CSV with the same report columns works too. If your report is an Excel workbook, save its Positions sheet as CSV first. Trades need a stop loss so R can be worked out.'));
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

  /* A short video and a written guide, so the setup is clear before anything is installed. */
  function guideCard(){
    const card=el('section',undefined,'n-out mt-card mt-guide');
    card.append(el('h3','How MetaTrader works with Ledgerline'));
    const video=document.createElement('video');video.className='mt-video';video.controls=true;video.preload='metadata';video.poster='/metatrader/how-it-works.jpg';video.playsInline=true;
    video.setAttribute('aria-label','Video guide: bringing MetaTrader 5 trades into Ledgerline, about 80 seconds, with captions on screen');
    const src=document.createElement('source');src.src='/metatrader/how-it-works.mp4';src.type='video/mp4';video.append(src,el('p','Your browser cannot play this video. The steps are written below.'));
    card.append(video,el('p','About 80 seconds. The steps are captioned on screen and written out below.','mt-note'));
    const two=el('div',undefined,'mt-two');
    const a=el('div');a.append(el('h4','Import a report'),el('p','Every plan. Save a history report from MetaTrader and upload it below. Good for a first load of your past trades.'));
    const b=el('div');b.append(el('h4','Live sync'),el('p','Pro. A read-only script inside MetaTrader sends each trade a few seconds after it closes, so the journal fills itself.'));
    two.append(a,b);card.append(two);
    const facts=el('ul',undefined,'mt-facts');
    for(const t of ['One trade per position. Partial closes and scale-ins are added up, with a volume-weighted entry and exit.','R comes from your stop loss. A trade with no stop loss is skipped and listed, never guessed.','Times are converted from your broker’s server time to UTC.','Closed trades only. It cannot place, change or close an order, and no password is ever asked for.','Sending the same trade twice does nothing.'])facts.append(el('li',t));
    card.append(facts);
    const faq=document.createElement('details');faq.className='mt-faq';faq.append(el('summary','Not connecting? Check these'));
    const fl=el('ul');
    for(const t of ['MetaTrader must be open with the script on a chart, or running on a VPS.','In MetaTrader open the Experts tab at the bottom. “not sent (-1)” means the address is not in Tools, Options, Expert Advisors, Allow WebRequest for listed URL.','“This token is not valid” means the connection was disconnected here, or the token was pasted wrong. Create a new connection and paste the new token.','“Live sync needs an active Pro plan” means your plan has lapsed. Trades already imported stay.','Algorithmic trading must be switched on (the Algo Trading button in MT5’s toolbar).','Only fully closed positions are sent. A position that is still partly open waits until its last part closes.'])fl.append(el('li',t));
    faq.append(fl);card.append(faq);return card;
  }

  const SEEN_MS=10*60_000;
  const connected=(l)=>l.lastSeenAt&&Date.now()-new Date(l.lastSeenAt).getTime()<SEEN_MS;
  const copyButton=(label,text)=>{const b=btn(label,'btn-secondary',async()=>{try{await navigator.clipboard.writeText(text);b.textContent='Copied';}catch{b.textContent='Select and copy it';}setTimeout(()=>{b.textContent=label;},2000);});return b;};
  const step=(n,title,...body)=>{const li=el('li',undefined,'mt-step');li.append(el('span',String(n),'mt-n n-in'));const box=el('div');box.append(el('h4',title),...body);li.append(box);return li;};

  function liveCard(){
    const card=el('section',undefined,'n-out mt-card');card.append(el('h3','Live sync'));
    card.append(el('p','Optional, and set up once. A small read-only script inside MetaTrader sends each trade to your journal a few seconds after the position is fully closed. Partial closes and scale-ins are added up into one trade, and times are converted to UTC. It never places, changes or closes a trade.'));
    if(!state.live){card.append(upgrade('Live sync is part of Pro. It switches on as soon as your payment is confirmed.'));return card;}
    const origin=new URL(apiUrl).origin;
    const steps=el('ol',undefined,'mt-steps');

    const dl=el('div',undefined,'mt-actions');
    for(const [label,file] of [['Download MT5 script','LedgerlineBridge.mq5'],['Download MT4 script','LedgerlineBridge.mq4']]){const a=el('a',label,'btn btn-secondary');a.href='/metatrader/'+file;a.download=file;dl.append(a);}
    steps.append(step(1,'Add the script to MetaTrader',el('p','In MetaTrader choose File, Open Data Folder. Put the file in MQL5/Experts (MT5) or MQL4/Experts (MT4), then restart MetaTrader.'),dl));

    const addr=el('div',undefined,'mt-actions');addr.append(el('code',origin,'mt-code'),copyButton('Copy site address',origin));
    steps.append(step(2,'Allow the site in MetaTrader',el('p','In Tools → Options → Expert Advisors, turn on Allow WebRequest for listed URL and add this site address.'),addr));

    const name=el('input');name.className='n-in';name.placeholder='Name, like My MT5';name.maxLength=40;name.setAttribute('aria-label','Connection name');
    const kind=el('select');kind.className='n-in';kind.setAttribute('aria-label','Platform');for(const [v,t] of [['mt5','MetaTrader 5'],['mt4','MetaTrader 4']]){const o=el('option',t);o.value=v;kind.append(o);}
    const out=el('p',undefined,'mt-result');out.setAttribute('role','status');
    const make=btn('Create connection','btn-primary',async()=>{
      make.classList.add('is-loading');make.disabled=true;
      mutation++;saving++;
      try{const r=await request('/api/metatrader','POST',{action:'link',label:name.value,platform:kind.value});secret=r.token;state=r;polls=0;paint();liveMotion.setStatus('Waiting for your MetaTrader bridge', 'busy');}
      catch(e){note(out,e.message);make.classList.remove('is-loading');make.disabled=false;}
      finally{saving--;poll();}
    });
    const row=el('div',undefined,'mt-actions mt-connection-form');row.append(name,kind,make);
    const three=[el('p','Create a connection, then attach the bridge to a chart. In the bridge’s Inputs tab, paste the full URL below into LedgerlineUrl, and the token into Token.')];
    const endpoint=el('div',undefined,'mt-actions');endpoint.append(el('code',apiUrl,'mt-code'),copyButton('Copy bridge URL',apiUrl));
    three.push(endpoint);
    if(secret){
      const box=el('div',undefined,'mt-token');
      box.append(el('p','Copy this token now. It is shown once and Ledgerline keeps only a fingerprint.'),el('code',secret),copyButton('Copy token',secret));three.push(box);
    }
    three.push(row,out);steps.append(step(3,'Create your connection',...three));

    liveStatusMount=el('div');
    liveStatusSignature='';
    const check=btn('Check now','btn-secondary',async()=>{
      check.classList.add('is-loading');check.disabled=true;
      try{await refresh(true);}finally{check.classList.remove('is-loading');check.disabled=false;poll();}
    });
    steps.append(step(4,'Check that it is connected',el('p','This turns green within a few minutes. MetaTrader has to stay open with the script on a chart, or run on a VPS. Trades with no stop loss are skipped.'),liveStatusMount,check,liveMotion.element));
    card.append(steps);renderTerminals();return card;
  }

  function renderTerminals(){
    if(!liveStatusMount)return;
    const sig=JSON.stringify(state.links.map(l=>[l.id,l.lastSeenAt,Boolean(connected(l))]));
    if(sig===liveStatusSignature)return;
    liveStatusSignature=sig;
    const list=el('ul',undefined,'mt-links');
    const status=el('p',undefined,'mt-result');status.setAttribute('role','status');
    for(const l of state.links){
      const li=el('li'),ok=connected(l);
      const when=ok?'Connected':l.lastSeenAt?'Last seen '+new Date(l.lastSeenAt).toLocaleString()+'. Is MetaTrader open with the script on a chart?':'Waiting for the script to connect.';
      const chip=el('span',ok?'Connected':l.lastSeenAt?'Not seen lately':'Waiting','mt-chip'+(ok?' is-ok':''));
      const text=el('span');text.append(el('strong',`${l.label} (${l.platform.toUpperCase()})`),el('br'),el('small',when));
      const left=el('span',undefined,'mt-left');left.append(chip,text);
      const disconnect=btn('Disconnect','btn-danger',async()=>{
        mutation++;saving++;disconnect.disabled=true;
        try{state=await request('/api/metatrader','POST',{action:'revoke',id:l.id});secret='';liveUpdate++;liveRolling=false;liveMotion.reset();paint();}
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
  function applyLiveProgress(next,manual,wasWaiting){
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
    }else if(!liveRolling&&(manual||(wasWaiting&&connectedLinks(next.links))||(liveMotion.element.dataset.phase==='busy'&&!connectedLinks(next.links)))){
      if(connectedLinks(next.links))liveMotion.setStatus('MetaTrader is connected', 'done');
      else if(next.links.length)liveMotion.setStatus(polls>=75?'Still waiting. Check the bridge and try again.':'Waiting for your MetaTrader bridge',polls>=75?'idle':'busy');
      else liveMotion.setStatus('Create a terminal connection first', 'idle');
    }
  }
  async function refresh(manual=false){
    if(refreshing||saving)return;
    refreshing=true;
    const version=mutation, wasWaiting=state.links.some(l=>!connected(l));
    if(manual&&!liveRolling)liveMotion.setStatus('Checking your MetaTrader connection', 'busy');
    try{
      const next=await request('/api/metatrader','GET');
      if(version!==mutation||!host.isConnected)return;
      if(next.live!==state.live){state=next;liveUpdate++;liveRolling=false;liveMotion.reset();paint();return;}
      state=next;renderTerminals();applyLiveProgress(next,manual,wasWaiting);
      const meter=host.querySelector('.mt-meter'), fill=host.querySelector('.mt-bar i');
      if(meter&&fill&&next.limit!==null){
        meter.textContent=`${next.used} of ${next.limit} free imports used this month`;
        fill.style.width=Math.min(100,next.used/next.limit*100)+'%';
      }
    }catch(e){if(manual&&version===mutation&&host.isConnected)liveMotion.setStatus(e.message||'Could not check MetaTrader. Try again.', 'idle');}
    finally{refreshing=false;}
  }
  function poll(){
    clearTimeout(pollTimer);
    if(!host.isConnected||!state?.live||!state.links.length)return;
    if(polls>=75&&!connectedLinks(state.links))return;
    pollTimer=setTimeout(async()=>{
      if(!host.isConnected)return;
      if(!document.hidden&&!host.closest('[hidden]')&&!saving){
        if(!connectedLinks(state.links))polls++;
        await refresh();
        if(polls>=75&&!connectedLinks(state.links))liveMotion.setStatus('Still waiting. Check the bridge and try again.', 'idle');
      }
      poll();
    },8000);
  }

  function paint(){liveStatusMount=undefined;host.replaceChildren(guideCard(),importCard(),liveCard());poll();}
  void load();
}
