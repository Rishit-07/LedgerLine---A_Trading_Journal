import {node,button} from '../../pages/workspace-ui.js';
import {communityAvatar} from '../../pages/profile-picture.js';
import {stateMessage,progressText,streakRule} from '../../pages/streak-view.js';
import {parseStreakInvite,streakInvitePath} from '../../streak-invite.js';
import {bindStreakShare,shareMarkup} from '../../pages/streak-share.js';
import './page.css';

const NS='http://www.w3.org/2000/svg';
const flame=()=>{const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('class','sk-flame');const p=document.createElementNS(NS,'path');p.setAttribute('d','M13 2c2 6 6 8 6 13a7 7 0 1 1-14 0c0-3 2-5 4-7 0 3 1 4 2 4 1-3 3-6 2-10Z');s.append(p);return s;};
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const WEEK=['Mo','Tu','We','Th','Fr','Sa','Su'];
const ymd=(y,m,d)=>y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
const name=f=>f.name||'A Ledgerline member';

export const streakHubPage={title:'Streak',description:'Your journaling streak, your friends and your battles.',endpoint:'/api/streak',
 content:'<div class="sk" data-streak-hub></div>',
 bind(page,{data,request}){
  const root=page.querySelector('[data-streak-hub]');
  let state=data,tab=new URLSearchParams(location.search).get('tab')==='friends'||new URLSearchParams(location.search).has('invite')?'friends':'personal';
  const tabs=node('div','','sk-tabs'),personal=node('div','','sk-panel'),friends=node('div','','sk-panel');
  tabs.setAttribute('role','tablist');
  const tabButtons={};
  for(const [key,label] of [['personal','Personal'],['friends','Friends']]){
   const b=node('button',label,'sk-tab');b.type='button';b.setAttribute('role','tab');b.dataset.tab=key;
   if(key==='friends')b.append(node('span','','sk-pin'));
   b.addEventListener('click',()=>show(key));tabs.append(b);tabButtons[key]=b;
  }
  page.insertAdjacentHTML('beforeend',shareMarkup);
  const share=bindStreakShare(page,request);
  root.append(tabs,personal,friends);
  function show(key){
   tab=key;personal.hidden=key!=='personal';friends.hidden=key!=='friends';
   for(const [k,b] of Object.entries(tabButtons)){b.setAttribute('aria-selected',String(k===key));b.classList.toggle('sk-active',k===key);}
   const url=new URL(location.href);url.searchParams.delete('invite');if(key==='friends')url.searchParams.set('tab','friends');else url.searchParams.delete('tab');history.replaceState(null,'',url.pathname+url.search);
   if(key==='friends')void loadSocial();
  }

  /* ---------- Personal ---------- */
  const today=state.today?new Date(state.today+'T00:00:00'):new Date();
  let view={y:today.getFullYear(),m:today.getMonth()},month=[];
  const hero=node('section','','sk-hero n-out'),monthBox=node('section','','sk-month'),rest=node('form','','n-out ws-card ws-stack sk-rest'),restMsg=node('p','','sk-msg');restMsg.setAttribute('role','status');
  const more=node('div','','btn-row');const shareBtn=button('Share streak',()=>share(state,()=>{}));shareBtn.className='btn btn-primary';const jl=node('a','Open journal','btn btn-secondary');jl.href='/journal';more.append(shareBtn,jl);
  personal.append(hero,monthBox,rest,more);
  function paintHero(){
   hero.replaceChildren();
   const left=node('div','','sk-hero-text');
   left.append(node('strong',String(state.current),'sk-big'),node('span',state.current===1?'day streak!':'day streak!','sk-big-label'),node('p',stateMessage(state),'sk-hero-note'));
   const right=node('div','','sk-hero-side');right.append(flame());
   const facts=node('ul','','sk-facts');
   for(const t of ['Best: '+state.best+(state.best===1?' day':' days'),progressText(state),Number.isInteger(state.level)?'Level '+state.level:''])if(t)facts.append(node('li',t));
   right.append(facts);hero.append(left,right);
   hero.dataset.live=state.current>0?'on':'off';
  }
  async function loadMonth(){
   const key=view.y+'-'+String(view.m+1).padStart(2,'0');
   try{month=(await request('/api/streak/month?month='+key,'GET')).days;}catch{month=[];}
   paintMonth();
  }
  function paintMonth(){
   monthBox.replaceChildren();
   const head=node('div','','sk-month-head');
   const prev=button('‹',()=>{view.m--;if(view.m<0){view.m=11;view.y--;}loadMonth();}),next=button('›',()=>{view.m++;if(view.m>11){view.m=0;view.y++;}loadMonth();});
   prev.setAttribute('aria-label','Previous month');next.setAttribute('aria-label','Next month');
   const nav=node('div','','btn-row');nav.append(prev,next);head.append(node('h2',MONTHS[view.m]+' '+view.y),nav);
   const kinds=new Map(month.map(d=>[d.day,d.kind]));
   const counted=month.filter(d=>d.kind==='trade'||d.kind==='review').length,rests=month.filter(d=>d.kind==='rest').length,closed=month.filter(d=>d.kind==='freeze').length;
   const stats=node('div','','sk-stats');
   for(const [n,l] of [[counted,'Days journaled'],[rests,'Rest days'],[closed,'Market-closed days']]){const t=node('div','','n-out sk-stat');t.append(node('strong',String(n)),node('span',l));stats.append(t);}
   const grid=node('div','','n-out sk-grid');grid.setAttribute('role','grid');grid.setAttribute('aria-label',MONTHS[view.m]+' '+view.y);
   for(const w of WEEK)grid.append(node('span',w,'sk-dow'));
   const first=(new Date(view.y,view.m,1).getDay()+6)%7,len=new Date(view.y,view.m+1,0).getDate();
   const on=d=>d>=1&&d<=len&&kinds.has(ymd(view.y,view.m,d));
   for(let i=0;i<first;i++)grid.append(node('span','','sk-empty'));
   for(let d=1;d<=len;d++){
    const col=(first+d-1)%7,kind=kinds.get(ymd(view.y,view.m,d));
    const cell=node('span',String(d),'sk-day');
    if(kind){cell.classList.add('sk-on','sk-'+kind);
     if(!(col>0&&on(d-1)))cell.classList.add('sk-start');if(!(col<6&&on(d+1)))cell.classList.add('sk-end');
     cell.setAttribute('aria-label',d+' '+MONTHS[view.m]+': '+({trade:'trade logged',review:'trade reviewed',rest:'rest day',freeze:'market closed, streak protected'}[kind]));}
    if(ymd(view.y,view.m,d)===state.today)cell.classList.add('sk-today');
    grid.append(cell);
   }
   monthBox.append(head,stats,grid,node('p',streakRule,'sk-rule'));
  }
  const field=node('textarea');field.name='note';field.maxLength=1000;field.rows=2;field.setAttribute('aria-label','Rest day note');
  const save=node('button','','btn btn-primary');save.textContent=state.manualRestToday?'Update rest note':'Log rest day';
  rest.append(node('h3','Sitting today out?'),node('p','Note that you stayed out of the market on purpose and keep your streak.'),field,save,restMsg);
  rest.addEventListener('submit',async e=>{e.preventDefault();save.disabled=true;restMsg.textContent='Saving…';
   try{state=await request('/api/streak/rest-day','POST',{note:field.value});field.value='';restMsg.textContent='Rest day saved.';save.textContent='Update rest note';paintHero();await loadMonth();}
   catch(error){restMsg.textContent=error.message;}finally{save.disabled=false;}});

  /* ---------- Friends ---------- */
  const msg=node('p','','sk-msg');msg.setAttribute('role','status');
  const inviteBox=node('section','','n-out ws-card ws-stack'),requests=node('section','','ws-stack'),list=node('section','','ws-stack'),battles=node('section','','ws-stack');
  friends.append(msg,requests,inviteBox,list,battles);
  const say=t=>{msg.textContent=t;};
  const run=(fn,done)=>async()=>{try{say('Working…');await fn();say(done||'');await loadSocial();}catch(e){say(e.message);}};
  function paintInvite(){
   inviteBox.replaceChildren(node('h2','Streak together'),node('p','Share your link, or paste a friend’s link or code. They get a notification and choose whether to accept.'));
   const link=state.inviteCode?new URL(streakInvitePath('/streak/invite',state.inviteCode),location.origin).href:'';
   const row=node('div','','btn-row');
   row.append(button('Copy invite link',async()=>{if(!link)return say('Your invite link is not ready yet.');try{await navigator.clipboard.writeText(link);say('Invite link copied.');}catch{field2.value=link;field2.select();say('Select and copy your invite link.');}}));
   const qrFigure=node('figure','','streak-invite-qr');qrFigure.hidden=true;const canvas=node('canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Your Ledgerline streak invite QR code');qrFigure.append(canvas);
   const qr=button('Show QR code',async()=>{if(!qrFigure.hidden){qrFigure.hidden=true;qr.textContent='Show QR code';return;}if(!link)return;try{const {drawInviteQr}=await import('../../pages/streak-invite-qr.js');await drawInviteQr(canvas,link);qrFigure.hidden=false;qr.textContent='Hide QR code';}catch{say('Could not show the QR code. Copy your link instead.');}});
   row.append(qr);
   const field2=node('input','','n-out');field2.readOnly=true;field2.setAttribute('aria-label','Your invite link');field2.value=link;
   const form=node('form','','streak-action-form');const input=node('input','','n-out');input.name='invite';input.required=true;input.maxLength=512;input.setAttribute('aria-label','Friend’s invite link or code');input.placeholder='Friend’s invite link or code';
   const incoming=new URLSearchParams(location.search).get('invite');if(incoming&&parseStreakInvite(incoming))input.value=incoming;else if(incoming&&/^[\da-f-]{36}$/i.test(incoming))input.value=incoming;
   const send=node('button','Send invite','btn btn-primary');form.append(input,send);
   form.addEventListener('submit',async e=>{e.preventDefault();const code=parseStreakInvite(input.value);
    if(!code)return say('Enter a Ledgerline invite link or a friend’s code.');
    if(code.toLowerCase()===String(state.inviteCode).toLowerCase())return say('That is your own invite link. Share it with a friend instead.');
    send.disabled=true;try{await request('/api/streak/friends/invite','POST',{code});input.value='';say('Invite sent. Your friend is notified and can accept it on this page.');await loadSocial();}catch(error){say(error.message);}finally{send.disabled=false;}});
   inviteBox.append(row,qrFigure,field2,form);
  }
  async function loadSocial(){
   let f,b;
   try{[f,b]=await Promise.all([request('/api/streak/friends','GET'),request('/api/streak/battles','GET')]);}catch{say('Could not load your friends. Reload to try again.');return;}
   const incoming=f.friends.filter(x=>x.status==='pending'&&!x.outgoing),outgoing=f.friends.filter(x=>x.status==='pending'&&x.outgoing),active=f.friends.filter(x=>x.status==='active');
   const challenges=b.battles.filter(x=>x.status==='pending'&&!x.outgoing);
   tabButtons.friends.querySelector('.sk-pin').textContent=incoming.length+challenges.length?String(incoming.length+challenges.length):'';
   tabButtons.friends.querySelector('.sk-pin').hidden=!(incoming.length+challenges.length);
   requests.replaceChildren();
   if(incoming.length||challenges.length){
    requests.append(node('h2','Waiting for you'));
    for(const x of incoming){const r=node('div','','n-out ws-card sk-row');r.append(communityAvatar(name(x),x.avatar),node('span',name(x)+' invited you to streak together'));const a=node('div','','btn-row');
     a.append(node('button','Accept','btn btn-primary'),button('Decline',run(()=>request('/api/streak/friends/end','POST',{id:x.id}),'Invite declined.')));a.firstChild.addEventListener('click',run(()=>request('/api/streak/friends/accept','POST',{id:x.id}),'You are now streaking together.'));r.append(a);requests.append(r);}
    for(const x of challenges){const r=node('div','','n-out ws-card sk-row');r.append(node('span',name(x)+' challenged you to a '+x.lengthDays+'-day streak battle'));const a=node('div','','btn-row');
     a.append(node('button','Accept battle','btn btn-primary'),button('Decline',run(()=>request('/api/streak/battles/respond','POST',{id:x.id,accept:false}),'Challenge declined.')));a.firstChild.addEventListener('click',run(()=>request('/api/streak/battles/respond','POST',{id:x.id,accept:true}),'Battle started. Journal every day to win.'));r.append(a);requests.append(r);}
   }
   list.replaceChildren(node('h2','Friends'));
   if(!active.length&&!outgoing.length)list.append(node('p','No friends yet. Send an invite above and your streak together starts when they accept.','sk-empty-note'));
   const busy=new Set(b.battles.filter(x=>x.status==='pending'||x.status==='active').map(x=>x.name));
   for(const x of active){
    const r=node('div','','n-out ws-card sk-row');r.append(communityAvatar(name(x),x.avatar));
    const info=node('div','','sk-grow');info.append(node('strong',name(x)),node('small',(x.current||0)+(x.current===1?' day':' days')+' streak'));r.append(info);
    const a=node('div','','btn-row');
    if(!busy.has(x.name)){const len=node('select','','n-out');len.setAttribute('aria-label','Battle length');for(const d of [3,7,14])len.append(new Option(d+' days',String(d)));
     const go=button('Challenge',run(()=>request('/api/streak/battles','POST',{friendId:x.id,lengthDays:Number(len.value)}),'Challenge sent. '+name(x)+' can accept it on this page.'));a.append(len,go);}
    a.append(button('End friendship',run(()=>request('/api/streak/friends/end','POST',{id:x.id}),'Friendship ended.')));
    r.append(a);list.append(r);
   }
   for(const x of outgoing){const r=node('div','','n-out ws-card sk-row');r.append(communityAvatar(name(x),x.avatar),node('span',name(x)+' · invite sent'));r.append(button('Cancel invite',run(()=>request('/api/streak/friends/end','POST',{id:x.id}),'Invite removed.')));list.append(r);}
   battles.replaceChildren(node('h2','Battles'));
   const live=b.battles.filter(x=>x.status!=='declined'&&x.status!=='ended'&&!(x.status==='pending'&&!x.outgoing));
   if(!live.length)battles.append(node('p','No battles yet. Challenge a friend for 3, 7 or 14 days. Whoever journals more days wins. Nothing is staked.','sk-empty-note'));
   for(const x of live){
    const r=node('div','','n-out ws-card sk-row'),info=node('div','','sk-grow');
    let line;
    if(x.status==='pending')line='Waiting for '+name(x)+' to accept';
    else if(x.status==='active'){const n=Math.min(x.lengthDays,Math.max(1,Math.floor((new Date(state.today+'T00:00:00')-new Date(x.startedOn+'T00:00:00'))/86400000)+1));line='Day '+n+' of '+x.lengthDays;}
    else line=({tie:'Tie',won:'You won',lost:'They won'})[x.result]||'Finished';
    info.append(node('strong','Battle with '+name(x)),node('small',x.lengthDays+' days · '+line));
    if(x.status==='active'){const p=node('progress');p.max=x.lengthDays;p.value=Math.min(x.lengthDays,Math.max(1,Math.floor((new Date(state.today+'T00:00:00')-new Date(x.startedOn+'T00:00:00'))/86400000)+1));p.setAttribute('aria-label','Battle progress');info.append(p);}
    r.append(info);
    if(x.status==='pending'&&x.outgoing)r.append(button('Cancel',run(()=>request('/api/streak/battles/cancel','POST',{id:x.id}),'Challenge cancelled.')));
    battles.append(r);
   }
  }

  paintHero();paintMonth();void loadMonth();paintInvite();show(tab);
  void loadSocial();
  const timer=setInterval(()=>{if(!page.isConnected){clearInterval(timer);return;}if(!document.hidden)void loadSocial();},20000);
 }};
