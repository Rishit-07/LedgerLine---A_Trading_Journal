import {node,button} from '../../pages/workspace-ui.js';
import {communityAvatar} from '../../pages/profile-picture.js';
import {stateMessage,streakRule,badgeMarkup,bindBadgeUnlock} from '../../pages/streak-view.js';
import {parseStreakInvite,streakInvitePath} from '../../streak-invite.js';
import {bindStreakShare,shareMarkup} from '../../pages/streak-share.js';
import {mountInline} from '../ledger-bot/index.js';
import {gsap} from 'gsap';
import {milestoneTrack,rewardLabels,ceremonyReward} from './track.js';
import {celebrateMilestone} from './celebrate.js';
import {bindFriends} from './friends.js';
import {bindMonthlyQuest} from './monthly-quest.js';
import {isStreakDayPending,pendingStreakCopy} from './daily-status.js';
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
 bind(page,{data,request,signal,morph,uid}){
  const root=page.querySelector('[data-streak-hub]');
  let state=data,badges=[],rewards=null;
  const params=new URLSearchParams(location.search);
  let tab=params.get('tab')==='friends'||params.has('invite')?'friends':'personal';
  page.insertAdjacentHTML('beforeend',shareMarkup+badgeMarkup);
  const showBadge=bindBadgeUnlock(page,request);
  const share=bindStreakShare(page,request);

  /* ---------- tabs ---------- */
  const tabs=node('div','','sk-tabs n-in');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Streak views');
  const personal=node('div','','sk-panel'),friends=node('div','','sk-panel'),tabButtons={};
  for(const [key,label,panel] of [['personal','Personal',personal],['friends','Friends',friends]]){
   const b=node('button',label,'sk-tab');b.type='button';b.setAttribute('role','tab');
   b.id='streak-tab-'+key;panel.id='streak-panel-'+key;
   b.setAttribute('aria-controls',panel.id);panel.setAttribute('aria-labelledby',b.id);panel.setAttribute('role','tabpanel');
   if(key==='friends')b.append(node('span','','sk-pin'));
   b.addEventListener('click',()=>show(key));
   b.addEventListener('keydown',event=>{
    if(event.altKey||event.ctrlKey||event.metaKey)return;
    const other=key==='personal'?'friends':'personal';
    const target={ArrowLeft:other,ArrowRight:other,Home:'personal',End:'friends'}[event.key];
    if(!target || !Object.hasOwn(tabButtons,target))return;
    event.preventDefault();
    for(const [id,control] of Object.entries(tabButtons))control.tabIndex=id===target?0:-1;
    tabButtons[target].focus();
   });
   tabs.append(b);tabButtons[key]=b;
  }
  const top=node('div','','sk-top'),shareBtn=button('Share streak',()=>share(state,()=>{}));
  top.append(tabs,shareBtn);root.append(top,personal,friends);
  function show(key){
   tab=key;personal.hidden=key!=='personal';friends.hidden=key!=='friends';
   for(const [k,b] of Object.entries(tabButtons)){b.setAttribute('aria-selected',String(k===key));b.classList.toggle('sk-active',k===key);b.tabIndex=k===key?0:-1;}
   const url=new URL(location.href);url.searchParams.delete('invite');if(key==='friends')url.searchParams.set('tab','friends');else url.searchParams.delete('tab');history.replaceState(history.state,'',url.pathname+url.search);
   if(key==='friends')void loadSocial();
   else void loadPersonalQuest();
  }

  /* ---------- hero ---------- */
  const reached=()=>[...LADDER].reverse().find(m=>state.current>=m.days);
  const upcoming=()=>LADDER.find(m=>state.current<m.days);
  const hero=node('section','','n-out sk-hero');
  let heroBot;
  signal?.addEventListener('abort',()=>heroBot?.destroy(),{once:true});
  function paintHero(first){
   if(signal?.aborted)return;
   heroBot?.destroy();
   hero.replaceChildren();
   hero.classList.toggle('sk-hero-pending',isStreakDayPending(state));
   const now=reached(),next=upcoming();
   const text=node('div','','sk-hero-text');
   const pill=node('span','','sk-pill');pill.append(flameIcon('sk-pill-flame'),node('span',now?'Past '+now.days+' days':state.current?'Getting started':'Ready when you are'));
   const big=node('div',String(state.current),'sk-big');big.setAttribute('aria-label',state.current+' day streak');
   text.append(pill,big,node('div','day streak','sk-big-label'),node('p',pendingStreakCopy(state)||stateMessage(state),'sk-hero-note'),node('p','Results never count here, only your process.','sk-hero-sub'));
   const stage=node('div','','sk-stage');
   const R=148,C=2*Math.PI*R,pct=next?Math.min(1,state.current/next.days):1;
   const ring=svg('svg',{viewBox:'0 0 320 320',class:'sk-ring',role:'img','aria-label':next?state.current+' of '+next.days+' days to '+next.name:'All milestones reached'},
    svg('defs',{},(()=>{const g=svg('linearGradient',{id:'sk-grad',x1:'0',y1:'0',x2:'1',y2:'1'});g.append(svg('stop',{offset:'0','stop-color':'#FFC95C'}),svg('stop',{offset:'1','stop-color':'#FF6B2C'}));return g;})()),
    svg('circle',{cx:160,cy:160,r:R,fill:'none',stroke:'var(--track)','stroke-width':14}),
    svg('circle',{cx:160,cy:160,r:R,fill:'none',stroke:'url(#sk-grad)','stroke-width':14,'stroke-linecap':'round',transform:'rotate(-90 160 160)','stroke-dasharray':C,'stroke-dashoffset':first&&!reduce()?C:C*(1-pct),class:'sk-arc'}));
   const botHost=node('div','','sk-bot');
   stage.append(ring,botHost,node('p',next?(next.days-state.current)+' days to '+next.name:'Every milestone reached','sk-stage-note'));
   hero.append(text,stage);
   heroBot=mountInline(botHost,{state:state.todayCounted?'cheer':'calm',size:150,interactive:false});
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
     cell.setAttribute('aria-label',d+' '+MONTHS[view.m]+': '+({trade:'trade journaled',review:'trade journaled',rest:'rest day',freeze:'market closed, streak protected'}[kind]));}
    if(ymd(view.y,view.m,d)===state.today){
     cell.classList.add('sk-today');cell.setAttribute('aria-current','date');
     if(!kind&&isStreakDayPending(state)){
      cell.classList.add('sk-today-pending');
      cell.setAttribute('aria-label',d+' '+MONTHS[view.m]+': today, not counted yet');
     }
    }
    grid.append(cell);
   }
   const status=node('p',stateMessage(state),'n-in sk-today-note');
   calCard.append(head,stats,grid,status);
  }

  /* ---------- milestones ---------- */
  const mileCard=node('section','','n-out sk-mile-card'),countCard=node('section','','n-out sk-side-card');
  function paintMilestones(){
   const next=upcoming(),earnedOn={};
   for(const x of badges){const m=x.key?.startsWith('streak-')?Number(x.key.slice(7)):0;if(m&&x.earnedAt)earnedOn[m]=new Date(x.earnedAt).toLocaleDateString('en-IN',{day:'numeric',month:'short'});}
   const refreshRewards=async()=>{rewards=await request('/api/rewards','GET');paintMilestones();};
   const pick=(m,el)=>{
    const b=badges.find(x=>x.key==='streak-'+m.days);
    celebrateMilestone({milestone:m,from:el,badge:{name:b?.title||m.days+'-day streak',earnedOn:earnedOn[m.days]},reward:rewards?ceremonyReward({days:m.days,rule:rewards.rule,vouchers:rewards.vouchers,request,refresh:refreshRewards}):null});
   };
   mileCard.replaceChildren(node('h3','Milestones'),node('p',next?next.name+' at '+next.days+' days, '+(next.days-state.current)+' more to go. Rest days never break the run.':'You have reached every streak milestone. Your best is '+state.best+' days.','sk-muted'),milestoneTrack({current:state.current,best:state.best,earnedDays:(state.badges||[]).filter(x=>x.key?.startsWith('streak-')).map(x=>Number(x.key.slice(7))),activeDays:state.activeDays,rewards:rewardLabels(rewards?.rule),earnedOn,onPick:pick}));
   const v=rewards?.vouchers?.find(x=>x.status==='available');
   if(v)mileCard.append(node('p','Your free month of Pro is waiting to be claimed.','sk-step-reward'));
   const links=node('div','','btn-row');
   const b1=node('a','Open badges','btn btn-secondary');b1.href='/badges';
   const b2=node('a','Open rewards','btn btn-secondary');b2.href='/rewards';links.append(b1,b2);
   mileCard.append(links);
   countCard.replaceChildren(node('h3','What counts toward your streak'));
   const ul=node('ul','','sk-checks');
   for(const t of ['You journal a trade on the day: save a review, a note or your mood on it','Logging a trade on its own does not count until you journal it','You log a rest day when you sit out','A scheduled market closure keeps an active streak safe','Badges, certificates and rewards need real journaling: at least 40% of a milestone\u2019s days must have a journaled trade. Rest days alone do not earn them.'])ul.append(node('li',t));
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
  left.append(calCard,rest);right.append(countCard);layout.append(left,right);
  personal.append(hero,rule);
  const {load:loadPersonalQuest}=bindMonthlyQuest({root:personal,request,signal,isActive:()=>tab==='personal'});
  personal.append(mileCard,layout);

  /* ---------- friends ---------- */
  const social=bindFriends({root:friends,state,request,params,pin:tabButtons.friends.querySelector('.sk-pin'),dayNumber,signal,uid});
  const loadSocial=social.load;

  /* ---------- go ---------- */
  showBadge(state);
  paintHero(!morph);paintMilestones();paintMonth();void loadMonth();show(tab);
  void request('/api/streak/badges','GET').then(r=>{badges=r.items;paintMilestones();}).catch(()=>{});
  void request('/api/rewards','GET').then(r=>{rewards=r;paintMilestones();}).catch(()=>{});
  if(tab!=='friends')void loadSocial();
  const timer=setInterval(()=>{if(!page.isConnected){clearInterval(timer);return;}if(!document.hidden)void (tab==='friends'?loadSocial():loadPersonalQuest());},20000);
  signal?.addEventListener('abort',()=>clearInterval(timer),{once:true});
 }};
