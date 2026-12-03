import {shareBadge,shareCertificate,downloadCertificate} from './share.js';
import {node,button,formatDate} from '../../pages/workspace-ui.js';
import {milestoneTrack,rewardLabels,ceremonyReward} from '../streak/track.js';
import {celebrateMilestone} from '../streak/celebrate.js';
import './page.css';

const NS='http://www.w3.org/2000/svg';
function icon(d){const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('class','rw-icon');const p=document.createElementNS(NS,'path');p.setAttribute('d',d||'');s.append(p);return s;}
const days=ms=>Math.max(0,Math.ceil(ms/86400000));

export const rewardsPage={title:'Rewards',description:'Streak rewards, free Pro months and certificates for the habits you build.',endpoint:'/api/rewards',
 content:'<section class="n-out ws-card ws-stack rw" data-rewards></section>',
 bind(page,{data,request,reload}){
  const root=page.querySelector('[data-rewards]'),msg=node('p','','rw-msg');msg.setAttribute('role','status');
  const say=t=>{msg.textContent=t;};
  function paint(){
   const {rule,streak,nextVoucher,vouchers,certificates}=data;
   root.replaceChildren();
   const vs=node('section','','rw-block');vs.append(node('h2','Streak rewards'));
   vs.append(node('p','Journal '+rule.discountBadges.map(k=>k.replace('streak-','')).join(' or ')+' days in a row for '+rule.discountPercent+'% off one Pro payment, or '+rule.badges.filter(k=>!rule.discountBadges.includes(k)).map(k=>k.replace('streak-','')).join(' or ')+' days for '+rule.proMonths+' month of Pro. Each reward comes once per milestone and stays claimable for '+rule.claimDays+' days. A claimed discount applies at your next Pro checkout for '+rule.discountUseDays+' days. It also works when you extend an active Pro plan: the new time starts after your current period ends. It is not added on top of the second-payment 30% off. Rewards need real journaling: at least 40% of the milestone days must be a logged or reviewed trade.'));
   const earnedOn={};for(const c of certificates){if(c.key.startsWith('streak-')&&c.earnedAt)earnedOn[Number(c.key.slice(7))]=new Date(c.earnedAt).toLocaleDateString('en-IN',{day:'numeric',month:'short'});}
   vs.append(milestoneTrack({current:streak.current,best:streak.best??streak.current,earnedDays:Object.keys(earnedOn).map(Number),rewards:rewardLabels(rule),earnedOn,onPick:(m,el)=>{
    const c=certificates.find(x=>x.key==='streak-'+m.days);
    celebrateMilestone({milestone:m,from:el,badge:{name:c?.name||m.days+'-day streak',earnedOn:earnedOn[m.days]},reward:ceremonyReward({days:m.days,rule,vouchers,request,refresh:async()=>{data=await reload();paint();}})});
   }}));
   if(nextVoucher)vs.append(node('p','Next voucher: '+nextVoucher.name+', '+Math.min(streak.current,nextVoucher.target)+' of '+nextVoucher.target+' days.','rw-next'));
   if(!vouchers.length)vs.append(node('p','No rewards yet. Keep journaling and your first one appears here.','rw-empty'));
   for(const v of vouchers){
    const off=v.reward==='pro_discount',name=off?rule.discountPercent+'% off Pro':'1 month of Pro';
    const row=node('div','','rw-voucher rw-'+v.status);
    const detail={available:'Ready to claim until '+formatDate(v.expires_at)+' ('+days(Date.parse(v.expires_at)-Date.now())+' days left)',claimed:'Claimed '+formatDate(v.claimed_at)+' · Pro until '+formatDate(v.pro_until),ready:'Applied at your next Pro checkout until '+formatDate(v.use_until),used:'Used on a Pro payment',expired:'Expired '+formatDate(off&&v.use_until?v.use_until:v.expires_at)}[v.status];
    const info=node('div');info.append(node('strong',name+' · '+v.badge_name),node('span',detail));
    row.append(info);
    if(v.status==='available')row.append(button(off?'Claim '+rule.discountPercent+'% off':'Claim free month',async()=>{try{const r=await request('/api/rewards','POST',{action:'claim',id:v.id});say(off?'Ready. It is applied to your next Pro payment until '+formatDate(r.useUntil)+'.':'Pro is active until '+formatDate(r.proUntil)+'.');data=await reload();paint();}catch(e){say(e.message);}}));
    if(v.status==='ready'){const go=node('a','Go to Subscriptions','btn btn-secondary');go.href='/subscriptions';row.append(go);}
    vs.append(row);
   }
   root.append(vs);
   const cs=node('section','','rw-block');cs.append(node('h2','Certificates'),node('p','Each badge you earn comes with a certificate you can download. It names the badge and the date you earned it. It never shows results or money.'));
   const grid=node('div','','rw-certs');
   for(const c of certificates){
    const earned=!!c.earnedAt,card=node('div','','rw-cert'+(earned?'':' rw-locked'));
    card.append(icon(c.iconPath),node('strong',c.name),node('span',earned?'Earned '+formatDate(c.earnedAt):'Locked. '+(c.description??'Earn this badge to unlock its certificate.')));
    if(earned){
     const act=(label,fn)=>button(label,async()=>{try{say(await fn()||'');}catch(e){say(e.message);}});
     const row=node('div','','rw-cert-acts');
     row.append(act('Download certificate',()=>downloadCertificate(request,c.key)),act('Share certificate',()=>shareCertificate(request,c.key,c.name)),act('Share badge',()=>shareBadge({name:c.name,earnedOn:formatDate(c.earnedAt),category:c.category})));
     card.append(row);
    }
    grid.append(card);
   }
   cs.append(grid);root.append(cs);
   const more=node('a','See all badges','btn btn-secondary');more.href='/badges';root.append(more,msg);
  }
  paint();
 }};
