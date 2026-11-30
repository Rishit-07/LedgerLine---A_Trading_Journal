import {node,button} from '../../pages/workspace-ui.js';
import {communityAvatar} from '../../pages/profile-picture.js';
import {stateMessage,streakRule,badgeMarkup,bindBadgeUnlock} from '../../pages/streak-view.js';
import {parseStreakInvite,streakInvitePath} from '../../streak-invite.js';
import {bindStreakShare,shareMarkup} from '../../pages/streak-share.js';
import {mountInline} from '../ledger-bot/index.js';
import {gsap} from 'gsap';
import './page.css';

const NS='http://www.w3.org/2000/svg';
const svg=(tag,attrs={},...kids)=>{const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);e.append(...kids);return e;};
const flameIcon=(cls)=>svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true',class:cls},svg('path',{d:'M13 2c2 6 6 8 6 13a7 7 0 1 1-14 0c0-3 2-5 4-7 0 3 1 4 2 4 1-3 3-6 2-10Z'}));
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const WEEK=['Mo','Tu','We','Th','Fr','Sa','Su'];
const LADDER=[{days:7,name:'First week'},{days:14,name:'Two weeks'},{days:30,name:'One month'},{days:60,name:'Two months'},{days:100,name:'Hundred days'}];
const ymd=(y,m,d)=>y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
const name=f=>f.name||'A Ledgerline member';
const reduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const dayNumber=(state,startedOn)=>Math.floor((new Date(state.today+'T00:00:00')-new Date(startedOn+'T00:00:00'))/86400000)+1;

export const streakHubPage={title:'Streak',description:'Your journaling streak, milestones, friends and battles.',endpoint:'/api/streak',
 content:'<div class="sk" data-streak-hub></div>',
 bind(page,{data,request}){
  const root=page.querySelector('[data-streak-hub]');
  let state=data,badges=[],rewards=null;
  const params=new URLSearchParams(location.search);
  let tab=params.get('tab')==='friends'||params.has('invite')?'friends':'personal';
  page.insertAdjacentHTML('beforeend',shareMarkup+badgeMarkup);
  const showBadge=bindBadgeUnlock(page,request);
  const share=bindStreakShare(page,request);

  /* ---------- tabs ---------- */
  const tabs=node('div','','sk-tabs n-in');tabs.setAttribute('role','tablist');
  const personal=node('div','','sk-panel'),friends=node('div','','sk-panel'),tabButtons={};
  for(const [key,label] of [['personal','Personal'],['friends','Friends']]){
   const b=node('button',label,'sk-tab');b.type='button';b.setAttribute('role','tab');
   if(key==='friends')b.append(node('span','','sk-pin'));
   b.addEventListener('click',()=>show(key));tabs.append(b);tabButtons[key]=b;
  }
  const top=node('div','','sk-top'),shareBtn=button('Share streak',()=>share(state,()=>{}));
  top.append(tabs,shareBtn);root.append(top,personal,friends);
  function show(key){
   tab=key;personal.hidden=key!=='personal';friends.hidden=key!=='friends';
   for(const [k,b] of Object.entries(tabButtons)){b.setAttribute('aria-selected',String(k===key));b.classList.toggle('sk-active',k===key);}
   const url=new URL(location.href);url.searchParams.delete('invite');if(key==='friends')url.searchParams.set('tab','friends');else url.searchParams.delete('tab');history.replaceState(null,'',url.pathname+url.search);
   if(key==='friends')void loadSocial();
  }

  /* ---------- hero ---------- */
  const reached=()=>[...LADDER].reverse().find(m=>state.current>=m.days);
  const upcoming=()=>LADDER.find(m=>state.current<m.days);
  const hero=node('section','','n-out sk-hero');
  function paintHero(first){
   hero.replaceChildren();
   const now=reached(),next=upcoming();
   const text=node('div','','sk-hero-text');
   const pill=node('span','','sk-pill');pill.append(flameIcon('sk-pill-flame'),node('span',now?'Past '+now.days+' days':state.current?'Getting started':'Ready when you are'));
   const big=node('div',String(state.current),'sk-big');big.setAttribute('aria-label',state.current+' day streak');
   text.append(pill,big,node('div','day streak','sk-big-label'),node('p',stateMessage(state),'sk-hero-note'),node('p','Results never count here, only your process.','sk-hero-sub'));
   const stage=node('div','','sk-stage');
   const R=148,C=2*Math.PI*R,pct=next?Math.min(1,state.current/next.days):1;
   const ring=svg('svg',{viewBox:'0 0 320 320',class:'sk-ring',role:'img','aria-label':next?state.current+' of '+next.days+' days to '+next.name:'All milestones reached'},
    svg('defs',{},(()=>{const g=svg('linearGradient',{id:'sk-grad',x1:'0',y1:'0',x2:'1',y2:'1'});g.append(svg('stop',{offset:'0','stop-color':'#FFC95C'}),svg('stop',{offset:'1','stop-color':'#FF6B2C'}));return g;})()),
    svg('circle',{cx:160,cy:160,r:R,fill:'none',stroke:'var(--track)','stroke-width':14}),
    svg('circle',{cx:160,cy:160,r:R,fill:'none',stroke:'url(#sk-grad)','stroke-width':14,'stroke-linecap':'round',transform:'rotate(-90 160 160)','stroke-dasharray':C,'stroke-dashoffset':first&&!reduce()?C:C*(1-pct),class:'sk-arc'}));
   const botHost=node('div','','sk-bot');
   stage.append(ring,botHost,node('p',next?(next.days-state.current)+' days to '+next.name:'Every milestone reached','sk-stage-note'));
   hero.append(text,stage);
   mountInline(botHost,{state:state.todayCounted?'cheer':'calm',size:150,interactive:false});
   if(first&&!reduce()){
    const arc=ring.querySelector('.sk-arc'),n={v:0};
    gsap.to(arc,{strokeDashoffset:C*(1-pct),duration:1.4,ease:'power3.out'});
    gsap.to(n,{v:state.current,duration:1.2,ease:'power2.out',onUpdate:()=>{big.textContent=String(Math.round(n.v));}});
    gsap.from(stage,{scale:.94,opacity:0,duration:.7,ease:'back.out(1.4)'});
   }
  }

  /* ---------- rule banner ---------- */
  const rule=node('section','','n-in sk-rule-card');
  const ruleIcon=node('span','','sk-rule-icon');ruleIcon.append(flameIcon('sk-rule-flame'));
  rule.append(ruleIcon,node('p',streakRule));

  /* ---------- calendar ---------- */
  const today=state.today?new Date(state.today+'T00:00:00'):new Date();
  let view={y:today.getFullYear(),m:today.getMonth()},month=[];
  const calCard=node('section','','n-out sk-cal-card');
  async function loadMonth(){
   try{month=(await request('/api/streak/month?month='+view.y+'-'+String(view.m+1).padStart(2,'0'),'GET')).days;}catch{month=[];}
   paintMonth();
  }
  function paintMonth(){
   calCard.replaceChildren();
   const head=node('div','','sk-cal-head');
   const prev=button('‹',()=>{view.m--;if(view.m<0){view.m=11;view.y--;}void loadMonth();}),next=button('›',()=>{view.m++;if(view.m>11){view.m=0;view.y++;}void loadMonth();});
   prev.setAttribute('aria-label','Previous month');next.setAttribute('aria-label','Next month');
   const nav=node('div','','btn-row');nav.append(prev,next);head.append(node('h2',MONTHS[view.m]+' '+view.y),nav);
   const kinds=new Map(month.map(d=>[d.day,d.kind]));
   const kept=month.filter(d=>d.kind==='trade'||d.kind==='review').length,rests=month.filter(d=>d.kind==='rest').length,closed=month.filter(d=>d.kind==='freeze').length;
   const stats=node('div','','sk-stats');
   const a=node('div','','sk-stat sk-stat-hot');a.append(flameIcon('sk-stat-flame'),node('strong',String(kept)),node('span','Days kept'));
   const b=node('div','','n-in sk-stat');b.append(node('span','','sk-pin-dot'),node('strong',String(rests)),node('span','Rest days'));
   stats.append(a,b);if(closed){const c=node('div','','n-in sk-stat');c.append(node('span','','sk-pin-dot sk-pin-closed'),node('strong',String(closed)),node('span','Market closed'));stats.append(c);}
   const grid=node('div','','sk-grid');grid.setAttribute('role','grid');grid.setAttribute('aria-label',MONTHS[view.m]+' '+view.y);
   for(const w of WEEK)grid.append(node('span',w,'sk-dow'));
   const first=(new Date(view.y,view.m,1).getDay()+6)%7,len=new Date(view.y,view.m+1,0).getDate();
   const counted=d=>{const k=kinds.get(ymd(view.y,view.m,d));return k==='trade'||k==='review'||k==='rest'||k==='freeze';};
   for(let i=0;i<first;i++)grid.append(node('span','','sk-day sk-void'));
   for(let d=1;d<=len;d++){
    const col=(first+d-1)%7,kind=kinds.get(ymd(view.y,view.m,d)),cell=node('span',String(d),'sk-day');
    if(kind){cell.classList.add('sk-on','sk-'+kind);
     if(!(col>0&&d>1&&counted(d-1)))cell.classList.add('sk-start');if(!(col<6&&d<len&&counted(d+1)))cell.classList.add('sk-end');
     cell.setAttribute('aria-label',d+' '+MONTHS[view.m]+': '+({trade:'trade logged',review:'trade reviewed',rest:'rest day',freeze:'market closed, streak protected'}[kind]));}
    if(ymd(view.y,view.m,d)===state.today)cell.classList.add('sk-today');
    grid.append(cell);
   }
   const status=node('p',stateMessage(state),'n-in sk-today-note');
   calCard.append(head,stats,grid,status);
  }

  /* ---------- milestones ---------- */
  const mileCard=node('section','','n-out sk-side-card'),nextCard=node('section','','n-out sk-side-card'),countCard=node('section','','n-out sk-side-card');
  function paintMilestones(){
   nextCard.replaceChildren(node('h3','Next milestone'));
   const next=upcoming();
   if(next){
    nextCard.append(node('p',next.name+' at '+next.days+' days. '+(next.days-state.current)+' more days. Rest days never break the run.','sk-muted'));
    const p=node('progress','','sk-progress');p.max=next.days;p.value=state.current;p.setAttribute('aria-label','Progress to '+next.name);
    const ends=node('div','','sk-ends');ends.append(node('span',String(state.current)),node('span',String(next.days)));nextCard.append(p,ends);
   }else nextCard.append(node('p','You have reached every streak milestone. Keep going for your own record: your best is '+state.best+' days.','sk-muted'));
   mileCard.replaceChildren(node('h3','Milestones'));
   const list=node('ul','','sk-ladder');
   for(const m of LADDER){
    const earned=state.best>=m.days,badge=badges.find(x=>x.key==='streak-'+m.days);
    const li=node('li','','sk-step'+(earned?' sk-done':''));
    li.append(node('span',String(m.days),'sk-step-day'),node('span','','sk-step-text'));
    const t=li.querySelector('.sk-step-text');t.append(node('strong',m.name),node('small',earned?(badge?.earnedAt?'Badge earned '+new Date(badge.earnedAt).toLocaleDateString('en-IN',{dateStyle:'medium'}):'Badge earned'):(m.days-state.current>0?(m.days-state.current)+' days to go':'Reached again')));
    if(badge?.earnedAt){
     const row=node('label','Show on my portfolio','sk-share'),sw=node('input');sw.type='checkbox';sw.className='n-switch n-in';sw.setAttribute('role','switch');sw.checked=!!badge.shared;
     const note=node('small','','sk-share-note');note.setAttribute('role','status');
     sw.addEventListener('change',async()=>{sw.disabled=true;try{const r=await request('/api/streak/badges','PUT',{key:badge.key,shared:sw.checked});badge.shared=r.shared;note.textContent=r.shared?'Visitors can see this badge.':'Hidden from your portfolio.';}catch(e){sw.checked=!!badge.shared;note.textContent=e.message;}finally{sw.disabled=false;}});
     row.append(sw);t.append(row,note);
    }
    if(m.days===100){
     const v=rewards?.vouchers?.find(x=>x.status==='available'),claimed=rewards?.vouchers?.some(x=>x.status==='claimed');
     t.append(node('small',v?'Your 1 month of Pro is waiting to be claimed':claimed?'1 month of Pro claimed':(rewards?'Reward: 1 month of Pro':''),'sk-step-reward'));
    }
    list.append(li);
   }
   const links=node('div','','btn-row');
   const b1=node('a','Open badges','btn btn-secondary');b1.href='/badges';
   const b2=node('a','Open rewards','btn btn-secondary');b2.href='/rewards';links.append(b1,b2);
   mileCard.append(list,links);
   countCard.replaceChildren(node('h3','What counts toward your streak'));
   const ul=node('ul','','sk-checks');
   for(const t of ['You log a trade on the day','You review a past trade on the day','You log a rest day when you sit out','A scheduled market closure keeps an active streak safe'])ul.append(node('li',t));
   countCard.append(ul);
  }

  /* ---------- rest day ---------- */
  const rest=node('form','','n-out sk-rest-form'),restMsg=node('p','','sk-msg');restMsg.setAttribute('role','status');
  const field=node('textarea','','n-in');field.name='note';field.maxLength=1000;field.rows=2;field.setAttribute('aria-label','Rest day note');
  const save=node('button',state.manualRestToday?'Update rest note':'Log rest day','btn btn-primary');
  rest.append(node('h3','Sitting today out?'),node('p','Note that you stayed out on purpose and keep your streak alive.','sk-muted'),field,save,restMsg);
  rest.addEventListener('submit',async e=>{e.preventDefault();save.disabled=true;restMsg.textContent='Saving...';
   try{state=await request('/api/streak/rest-day','POST',{note:field.value});field.value='';restMsg.textContent='Rest day saved.';save.textContent='Update rest note';showBadge(state);paintHero(false);paintMilestones();await loadMonth();}
   catch(error){restMsg.textContent=error.message;}finally{save.disabled=false;}});

  const layout=node('div','','sk-layout'),left=node('div','','sk-col'),right=node('div','','sk-col');
  left.append(calCard,rest);right.append(nextCard,mileCard,countCard);layout.append(left,right);
  personal.append(hero,rule,layout);

  /* ---------- friends ---------- */
  const msg=node('p','','sk-msg');msg.setAttribute('role','status');
  const requests=node('section','','sk-stack'),list=node('section','','n-out sk-friends'),battles=node('section','','sk-stack');
  friends.append(msg,requests,list,battles);
  const say=t=>{msg.textContent=t;};
  const run=(fn,done)=>async()=>{try{say('Working...');await fn();say(done||'');await loadSocial();}catch(e){say(e.message);}};
  function addFriendDialog(){
   const d=document.createElement('dialog');d.className='n-out sk-dialog';d.setAttribute('aria-label','Add a friend');
   const status=node('p','','sk-msg');status.setAttribute('role','status');
   const link=state.inviteCode?new URL(streakInvitePath('/streak/invite',state.inviteCode),location.origin).href:'';
   const row=node('div','','btn-row'),field2=node('input','','n-in');field2.readOnly=true;field2.value=link;field2.setAttribute('aria-label','Your invite link');
   const qrFigure=node('figure','','streak-invite-qr');qrFigure.hidden=true;const canvas=node('canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Your Ledgerline streak invite QR code');qrFigure.append(canvas);
   row.append(button('Copy invite link',async()=>{if(!link){status.textContent='Your invite link is not ready yet.';return;}try{await navigator.clipboard.writeText(link);status.textContent='Invite link copied.';}catch{field2.select();status.textContent='Select and copy your invite link.';}}));
   const qr=button('Show QR code',async()=>{if(!qrFigure.hidden){qrFigure.hidden=true;qr.textContent='Show QR code';return;}if(!link)return;try{const {drawInviteQr}=await import('../../pages/streak-invite-qr.js');await drawInviteQr(canvas,link);qrFigure.hidden=false;qr.textContent='Hide QR code';}catch{status.textContent='Could not show the QR code. Copy your link instead.';}});
   row.append(qr);
   const form=node('form','','sk-add-form'),input=node('input','','n-in');input.required=true;input.maxLength=512;input.setAttribute('aria-label','Friend invite link or code');input.placeholder='Paste a friend’s invite link or code';
   const incoming=params.get('invite');if(incoming&&(parseStreakInvite(incoming)||/^[\da-f-]{36}$/i.test(incoming)))input.value=incoming;
   const send=node('button','Send invite','btn btn-primary');form.append(input,send);
   form.addEventListener('submit',async e=>{e.preventDefault();const code=parseStreakInvite(input.value);
    if(!code){status.textContent='Enter a Ledgerline invite link or a friend’s code.';return;}
    if(code.toLowerCase()===String(state.inviteCode).toLowerCase()){status.textContent='That is your own invite link. Share it with a friend instead.';return;}
    send.disabled=true;try{await request('/api/streak/friends/invite','POST',{code});input.value='';status.textContent='Invite sent. Your friend is notified and can accept it on this page.';await loadSocial();}catch(error){status.textContent=error.message;}finally{send.disabled=false;}});
   d.append(node('h2','Add a friend'),node('p','Share your link or QR code, or paste a friend’s. Friends see only whether you kept your streak each day, never your trades or results.','sk-muted'),row,qrFigure,field2,form,status,button('Close',()=>d.close()));
   d.addEventListener('close',()=>d.remove());document.body.append(d);d.showModal();
   if(incoming)input.focus();
  }
  function pair(friend){
   const wrap=node('span','','sk-pair'),me=node('span','','sk-me');mountInline(me,{state:'calm',size:44,interactive:false});
   const av=communityAvatar(name(friend),friend.avatar);av.classList.add('sk-av');wrap.append(me,av);return wrap;
  }
  async function loadSocial(){
   let f,b;
   try{[f,b]=await Promise.all([request('/api/streak/friends','GET'),request('/api/streak/battles','GET')]);}catch{say('Could not load your friends. Reload to try again.');return;}
   const incoming=f.friends.filter(x=>x.status==='pending'&&!x.outgoing),outgoing=f.friends.filter(x=>x.status==='pending'&&x.outgoing),active=f.friends.filter(x=>x.status==='active');
   const challenges=b.battles.filter(x=>x.status==='pending'&&!x.outgoing),count=incoming.length+challenges.length;
   const pin=tabButtons.friends.querySelector('.sk-pin');pin.textContent=count?String(count):'';pin.hidden=!count;
   requests.replaceChildren();
   if(count){
    requests.append(node('h2','Waiting for you'));
    for(const x of incoming){const r=node('div','','n-out sk-row');r.append(pair(x),node('span',name(x)+' invited you to streak together','sk-grow'));const a=node('div','','btn-row');const yes=node('button','Accept','btn btn-primary');yes.addEventListener('click',run(()=>request('/api/streak/friends/accept','POST',{id:x.id}),'You are now streaking together.'));a.append(yes,button('Decline',run(()=>request('/api/streak/friends/end','POST',{id:x.id}),'Invite declined.')));r.append(a);requests.append(r);}
    for(const x of challenges){const r=node('div','','n-out sk-row');r.append(node('span',name(x)+' challenged you to a '+x.lengthDays+'-day streak battle','sk-grow'));const a=node('div','','btn-row');const yes=node('button','Accept battle','btn btn-primary');yes.addEventListener('click',run(()=>request('/api/streak/battles/respond','POST',{id:x.id,accept:true}),'Battle started. Keep your streak going every day.'));a.append(yes,button('Decline',run(()=>request('/api/streak/battles/respond','POST',{id:x.id,accept:false}),'Challenge declined.')));r.append(a);requests.append(r);}
   }
   list.replaceChildren();
   const head=node('div','','sk-friends-head');head.append(node('h2','Friend streaks'),button('Add a friend',addFriendDialog));
   list.append(head,node('p','Friends see only whether you kept your streak each day. Never your trades or results.','sk-muted'));
   if(!active.length&&!outgoing.length)list.append(node('p','No friends yet. Use Add a friend to share your invite link or QR code.','sk-empty-note'));
   const busy=new Set(b.battles.filter(x=>x.status==='pending'||x.status==='active').map(x=>x.name));
   for(const x of active){
    const r=node('div','','sk-friend');r.append(pair(x));
    const info=node('div','','sk-grow');info.append(node('strong',[node('span','You and ')].length?'You and '+name(x):''),node('small',(x.current||0)>0?name(x)+' is on a '+x.current+'-day streak':name(x)+' has no streak running'));r.append(info);
    const flame=node('span','','sk-flame-count');flame.append(flameIcon('sk-count-flame'),node('b',String(x.current||0)));flame.setAttribute('aria-label',name(x)+' streak, '+(x.current||0)+' days');r.append(flame);
    const a=node('div','','btn-row');
    if(!busy.has(x.name)){const len=node('select','','n-in');len.setAttribute('aria-label','Battle length');for(const d of [3,7,14])len.append(new Option(d+' days',String(d)));
     a.append(len,button('Challenge',run(()=>request('/api/streak/battles','POST',{friendId:x.id,lengthDays:Number(len.value)}),'Challenge sent. '+name(x)+' can accept it on this page.')));}
    a.append(button('End friendship',run(()=>request('/api/streak/friends/end','POST',{id:x.id}),'Friendship ended.')));
    r.append(a);list.append(r);
   }
   for(const x of outgoing){const r=node('div','','sk-friend');r.append(pair(x),node('div','','sk-grow'));r.querySelector('.sk-grow').append(node('strong','You and '+name(x)),node('small','Invite sent, waiting for them'));r.append(button('Cancel invite',run(()=>request('/api/streak/friends/end','POST',{id:x.id}),'Invite removed.')));list.append(r);}
   battles.replaceChildren(node('h2','Battles'));
   const live=b.battles.filter(x=>x.status==='active'||x.status==='completed'||(x.status==='pending'&&x.outgoing));
   if(!live.length)battles.append(node('p','No battles yet. Challenge a friend for 3, 7 or 14 days. Whoever keeps more days wins. Nothing is staked.','sk-empty-note'));
   for(const x of live){
    const card=node('div','','n-out sk-battle'),title=node('h3','Battle with '+name(x));
    const body=node('div','','sk-battle-body');
    if(x.status==='pending'){body.append(node('p','Waiting for '+name(x)+' to accept your '+x.lengthDays+'-day challenge.','sk-muted'),button('Cancel challenge',run(()=>request('/api/streak/battles/cancel','POST',{id:x.id}),'Challenge cancelled.')));}
    else{
     const n=Math.min(x.lengthDays,Math.max(1,dayNumber(state,x.startedOn))),done=x.status==='completed';
     const p=node('progress','','sk-progress');p.max=x.lengthDays;p.value=done?x.lengthDays:n;p.setAttribute('aria-label','Battle progress');
     const bar=node('div','','sk-bar-row');bar.append(p,node('b',(done?x.lengthDays:n)+' / '+x.lengthDays));
     const you=node('div','','sk-score');you.append(node('span','','sk-dot'),node('span','You'),node('b',x.mine+(x.mine===1?' day kept':' days kept')));
     const them=node('div','','sk-score');them.append(node('span','','sk-dot sk-dot-b'),node('span',name(x)),node('b',x.theirs+(x.theirs===1?' day kept':' days kept')));
     body.append(node('p',done?({won:'You won this battle.',lost:name(x)+' won this battle.',tie:'It ended in a tie.'})[x.result]:'The battle ends after day '+x.lengthDays+'. Whoever keeps the longest unbroken run wins.','sk-muted'),bar,you,them);
    }
    card.append(title,body);battles.append(card);
   }
  }

  /* ---------- go ---------- */
  showBadge(state);
  paintHero(true);paintMilestones();paintMonth();void loadMonth();show(tab);
  void request('/api/streak/badges','GET').then(r=>{badges=r.items;paintMilestones();}).catch(()=>{});
  void request('/api/rewards','GET').then(r=>{rewards=r;paintMilestones();}).catch(()=>{});
  void loadSocial();
  if(params.has('invite'))addFriendDialog();
  const timer=setInterval(()=>{if(!page.isConnected){clearInterval(timer);return;}if(!document.hidden&&tab==='friends')void loadSocial();},20000);
 }};
