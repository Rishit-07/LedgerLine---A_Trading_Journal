import {node,button,formatDate} from '../../pages/workspace-ui.js';
import './page.css';

const NS='http://www.w3.org/2000/svg';
function icon(d){const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('class','rw-icon');const p=document.createElementNS(NS,'path');p.setAttribute('d',d||'');s.append(p);return s;}
const days=ms=>Math.max(0,Math.ceil(ms/86400000));

export const rewardsPage={title:'Rewards',description:'Free Pro months and certificates for the habits you build.',endpoint:'/api/rewards',
 content:'<section class="n-out ws-card ws-stack rw" data-rewards></section>',
 bind(page,{data,request,reload}){
  const root=page.querySelector('[data-rewards]'),msg=node('p','','rw-msg');msg.setAttribute('role','status');
  const say=t=>{msg.textContent=t;};
  function paint(){
   const {rule,streak,nextVoucher,vouchers,certificates}=data;
   root.replaceChildren();
   const vs=node('section','','rw-block');vs.append(node('h2','Free Pro month'));
   vs.append(node('p','Journal for '+rule.badges.map(k=>k.replace('streak-','')).join(' or ')+' days in a row and Ledgerline gives you a voucher for '+rule.proMonths+' month of Pro, once per milestone. Each voucher stays claimable for '+rule.claimDays+' days. Claim it whenever you are ready within that time.'));
   if(nextVoucher){const bar=node('div','','rw-progress'),meter=node('meter');meter.min=0;meter.max=nextVoucher.target;meter.value=Math.min(streak.current,nextVoucher.target);bar.append(node('span','Next voucher: '+nextVoucher.name+' · '+Math.min(streak.current,nextVoucher.target)+' of '+nextVoucher.target+' days'),meter);vs.append(bar);}
   if(!vouchers.length)vs.append(node('p','No vouchers yet. Keep journaling and your first one appears here.','rw-empty'));
   for(const v of vouchers){
    const row=node('div','','rw-voucher rw-'+v.status);
    const info=node('div');info.append(node('strong','1 month of Pro · '+v.badge_name),node('span',v.status==='available'?'Claim by '+formatDate(v.expires_at)+' ('+days(Date.parse(v.expires_at)-Date.now())+' days left)':v.status==='claimed'?'Claimed '+formatDate(v.claimed_at)+' · Pro until '+formatDate(v.pro_until):'Expired '+formatDate(v.expires_at)));
    row.append(info);
    if(v.status==='available')row.append(button('Claim free month',async()=>{try{const r=await request('/api/rewards','POST',{action:'claim',id:v.id});say('Pro is active until '+formatDate(r.proUntil)+'.');data=await reload();paint();}catch(e){say(e.message);}}));
    vs.append(row);
   }
   root.append(vs);
   const cs=node('section','','rw-block');cs.append(node('h2','Certificates'),node('p','Each badge you earn comes with a certificate you can download. It names the badge and the date you earned it. It never shows results or money.'));
   const grid=node('div','','rw-certs');
   for(const c of certificates){
    const earned=!!c.earnedAt,card=node('div','','rw-cert'+(earned?'':' rw-locked'));
    card.append(icon(c.iconPath),node('strong',c.name),node('span',earned?'Earned '+formatDate(c.earnedAt):c.description));
    if(earned)card.append(button('Download certificate',async()=>{try{const f=await request('/api/rewards/certificate?badge='+encodeURIComponent(c.key),'GET');const a=node('a');a.download=f.filename;a.href='data:application/pdf;base64,'+f.pdf;a.click();}catch(e){say(e.message);}}));
    grid.append(card);
   }
   cs.append(grid);root.append(cs);
   const more=node('a','See all badges','btn btn-secondary');more.href='/badges';root.append(more,msg);
  }
  paint();
 }};
