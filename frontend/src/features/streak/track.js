import {node} from '../../pages/workspace-ui.js';
import './track.css';

export const MILESTONES=[{days:7,name:'First week'},{days:14,name:'Two weeks'},{days:30,name:'One month'},{days:60,name:'Two months'},{days:100,name:'Hundred days'}];
const NS='http://www.w3.org/2000/svg';
const svg=(d)=>{const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');const p=document.createElementNS(NS,'path');p.setAttribute('d',d);s.append(p);return s;};
const FLAME='M13 2c2 6 6 8 6 13a7 7 0 1 1-14 0c0-3 2-5 4-7 0 3 1 4 2 4 1-3 3-6 2-10Z';
const CHECK='M5 12.5l4.5 4.5L19 7.5';

/* A step-by-step track: earned steps, the next step highlighted, the rest ahead. Only describes what exists:
   badges for every step, and a Pro-month voucher for the days listed in rewardDays. */
export function milestoneTrack({current=0,best=0,earnedDays=null,activeDays=null,rewards={},earnedOn={},onPick=null}){
  const list=node('ol','','mt');list.setAttribute('aria-label','Streak milestones');
  const isEarned=(m)=>earnedDays?earnedDays.includes(m.days):best>=m.days;
  const nextIndex=MILESTONES.findIndex(m=>!isEarned(m));
  MILESTONES.forEach((m,i)=>{
    const done=isEarned(m),reachedOnly=!done&&best>=m.days,next=i===nextIndex,state=done?'done':next?'next':'future';
    const li=node('li','','mt-step mt-'+state);
    const prev=i?MILESTONES[i-1].days:0;
    li.style.setProperty('--p',next?Math.round(Math.max(0,Math.min(1,(current-prev)/(m.days-prev)))*100)+'%':'100%');
    const box=done&&onPick?node('button','','mt-node mt-press'):node('span','','mt-node');
    if(done&&onPick){box.type='button';box.setAttribute('aria-label',m.name+' reward. Open it.');box.addEventListener('click',()=>onPick(m,box));}
    box.append(svg(done?CHECK:FLAME),node('b',String(m.days)));
    li.append(box,node('span',m.name,'mt-name'));
    li.append(node('span',done?(earnedOn[m.days]?'Earned '+earnedOn[m.days]:'Earned'):reachedOnly?needText(m.days,activeDays):next?Math.max(0,m.days-current)+' days left':'Day '+m.days,'mt-state'));
    if(rewards[m.days])li.append(node('span',rewards[m.days],'mt-reward'));
    if(next)li.setAttribute('aria-current','step');
    list.append(li);
  });
  return list;
}

const needText=(days,active)=>{const need=Math.ceil(days*0.4);return active==null?'Streak reached. Log or review more trades to earn it':'Streak reached. Log or review '+Math.max(1,need-active)+' more trades to earn it';};
const when=(v)=>new Date(v).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});

/** The short label under each milestone that carries a reward, from the rewards rule the server sends. */
export function rewardLabels(rule){
  const out={};
  for(const key of rule?.badges??[]){
    const days=Number(String(key).replace('streak-',''));
    out[days]=(rule.discountBadges??[]).includes(key)?rule.discountPercent+'% off Pro':rule.proMonths+' month of Pro';
  }
  return out;
}

/** What the unlock ceremony says about this milestone's reward, and how to claim it. Null when the milestone has no reward. */
export function ceremonyReward({days,rule,vouchers=[],request,refresh}){
  const v=vouchers.find(x=>x.badge_key==='streak-'+days);
  if(!v)return null;
  const off=v.reward==='pro_discount';
  const name=off?rule.discountPercent+'% off your next Pro payment':rule.proMonths+' month of Pro';
  if(v.status==='available'){
    return {text:name+'. Claim it by '+when(v.expires_at)+'.',claimLabel:off?'Claim '+rule.discountPercent+'% off':'Claim free month',claim:async()=>{
      const r=await request('/api/rewards','POST',{action:'claim',id:v.id});await refresh?.();
      return off?'Ready. It is applied to your next Pro payment in Subscriptions until '+when(r.useUntil)+'.':'Pro is active until '+when(r.proUntil)+'.';}};
  }
  if(v.status==='ready')return {text:name+' is ready. It applies at checkout until '+when(v.use_until)+'.'};
  if(v.status==='claimed')return {text:name+' claimed. Pro until '+when(v.pro_until)+'.'};
  if(v.status==='used')return {text:name+' used on a payment.'};
  return {text:name+' expired on '+when(v.status==='expired'&&v.use_until?v.use_until:v.expires_at)+'.'};
}
