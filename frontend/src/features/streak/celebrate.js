import {gsap} from 'gsap';
import {node,button} from '../../pages/workspace-ui.js';
import {shareBadge} from '../rewards/share.js';
import './celebrate.css';

const NS='http://www.w3.org/2000/svg';
const FLAME='M13 2c2 6 6 8 6 13a7 7 0 1 1-14 0c0-3 2-5 4-7 0 3 1 4 2 4 1-3 3-6 2-10Z';
const flame=(cls)=>{const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('class',cls);const p=document.createElementNS(NS,'path');p.setAttribute('d',FLAME);s.append(p);return s;};
const reduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const COLORS=['#ffc95c','#ff8a3d','#ff6b2c','#7480ee','#ffffff','#9be3c4'];

/* Confetti on a canvas: plain particles with gravity and drag. Stops by itself and clears the canvas. */
function confetti(canvas,{count=170,x=0.5,y=0.42}={}){
  const ctx=canvas.getContext('2d');
  const dpr=Math.min(devicePixelRatio||1,2);
  const w=canvas.width=innerWidth*dpr,h=canvas.height=innerHeight*dpr;
  const parts=Array.from({length:count},()=>{
    const a=Math.random()*Math.PI*2,v=(6+Math.random()*14)*dpr;
    return {x:w*x,y:h*y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-5*dpr,r:(4+Math.random()*6)*dpr,rot:Math.random()*6,vr:(Math.random()-.5)*.4,c:COLORS[Math.floor(Math.random()*COLORS.length)],round:Math.random()<.3,life:1};
  });
  let raf=0,last=performance.now();
  const tick=(now)=>{
    const dt=Math.min(2,(now-last)/16.7);last=now;ctx.clearRect(0,0,w,h);let alive=0;
    for(const p of parts){
      p.vx*=Math.pow(.985,dt);p.vy=p.vy*Math.pow(.985,dt)+.32*dpr*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.rot+=p.vr*dt;p.life-=.0055*dt;
      if(p.life<=0||p.y>h+40)continue;alive++;
      ctx.save();ctx.globalAlpha=Math.max(0,Math.min(1,p.life*1.6));ctx.translate(p.x,p.y);ctx.rotate(p.rot);ctx.fillStyle=p.c;
      if(p.round){ctx.beginPath();ctx.arc(0,0,p.r/2,0,7);ctx.fill();}else ctx.fillRect(-p.r/2,-p.r/4,p.r,p.r/2);
      ctx.restore();
    }
    if(alive)raf=requestAnimationFrame(tick);else ctx.clearRect(0,0,w,h);
  };
  raf=requestAnimationFrame(tick);
  return ()=>{cancelAnimationFrame(raf);ctx.clearRect(0,0,w,h);};
}

/* The unlock ceremony for an earned streak milestone.
   milestone: {days,name}. badge: {name,earnedOn}. reward: {text, voucher?, claim?()}. from: the element that was tapped. */
export function celebrateMilestone({milestone,badge,reward,from,onClose}){
  const app=from?.closest?.('.n-root')||document.querySelector('.n-root');
  const opener=document.activeElement;
  const overlay=node('div','','cel');overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label',milestone.name+' reward');
  const glow=node('div','','cel-glow'),canvas=document.createElement('canvas');canvas.className='cel-canvas';canvas.setAttribute('aria-hidden','true');
  const flash=node('div','','cel-flash'),ring=node('div','','cel-ring');
  const tile=node('div','','cel-tile');tile.append(flame('cel-tile-flame'),node('b',String(milestone.days)),node('span','day streak'));
  const shards=node('div','','cel-shards');
  for(let i=0;i<14;i++){const s=node('i','','cel-shard');s.style.setProperty('--h',String(150+Math.round(Math.random()*60)));shards.append(s);}
  const card=node('section','','cel-card');
  const eyebrow=node('p','Epic streak reward','cel-eyebrow');
  const title=node('h2',milestone.name+', '+milestone.days+' days','cel-title');
  const medal=node('div','','cel-medal');medal.append(flame('cel-medal-flame'),node('b',String(milestone.days)));
  const lines=node('ul','','cel-lines');
  lines.append(node('li',(badge?.name||milestone.days+'-day streak')+' badge'+(badge?.earnedOn?', earned '+badge.earnedOn:'')));
  if(reward?.text)lines.append(node('li',reward.text,'cel-reward'));
  const status=node('p','','cel-status');status.setAttribute('role','status');
  const actions=node('div','','btn-row cel-actions');
  const keep=node('button','Keep going','btn btn-primary');keep.type='button';
  if(reward?.claim){
    const claim=node('button',reward.claimLabel||'Claim reward','btn btn-secondary');claim.type='button';
    claim.addEventListener('click',async()=>{claim.disabled=true;status.textContent='Claiming...';try{const text=await reward.claim();status.textContent=text||'Claimed.';claim.remove();}catch(e){status.textContent=e.message||'Could not claim this right now.';claim.disabled=false;}});
    actions.append(claim);
  }
  const shareBtn=node('button','Share badge','btn btn-secondary');shareBtn.type='button';
  shareBtn.addEventListener('click',async()=>{shareBtn.disabled=true;try{status.textContent=(await shareBadge(badge?.name?{name:badge.name,earnedOn:badge.earnedOn,category:'Streaks'}:{kind:'streak',days:milestone.days}))||'';}catch(e){status.textContent=e.message||'Could not share this right now.';}finally{shareBtn.disabled=false;}});
  actions.append(shareBtn,keep);
  card.append(medal,eyebrow,title,lines,status,actions);
  overlay.append(glow,canvas,flash,ring,shards,tile,card);
  document.body.append(overlay);

  let stopConfetti=()=>{},closed=false,tl=null;
  function finish(){
    if(closed)return;closed=true;stopConfetti();
    const done=()=>{overlay.remove();if(app){gsap.set(app,{clearProps:'transform,filter,opacity,transformOrigin,willChange'});}opener?.focus?.({preventScroll:true});onClose?.();};
    if(reduce()){done();return;}
    tl?.kill();
    gsap.timeline({onComplete:done})
      .to(card,{y:30,scale:.94,opacity:0,duration:.35,ease:'power2.in'},0)
      .to(overlay,{opacity:0,duration:.55,ease:'power1.inOut'},.1)
      .to(app,{scale:1,filter:'blur(0px) brightness(1)',duration:.8,ease:'expo.out'},0);
  }
  keep.addEventListener('click',finish);
  overlay.addEventListener('keydown',(e)=>{if(e.key==='Escape'){e.preventDefault();finish();}if(e.key==='Tab'){const f=[...overlay.querySelectorAll('button:not([disabled])')];if(!f.length)return;const a=f[0],z=f[f.length-1];if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus();}else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus();}}});

  if(reduce()){
    gsap.set([tile,shards,ring,flash],{display:'none'});gsap.set(card,{opacity:1});keep.focus({preventScroll:true});
    return;
  }

  /* 1 zoom out, 2 the tile leaves the tapped step and flies up, 3 it bursts, 4 the reward arrives */
  const r=from?.getBoundingClientRect?.();
  const sx=r?r.left+r.width/2-innerWidth/2:0,sy=r?r.top+r.height/2-innerHeight/2:200;
  gsap.set(app,{transformOrigin:'50% 40%',willChange:'transform,filter'});
  gsap.set(overlay,{opacity:0});gsap.set(card,{opacity:0,y:60,scale:.9});gsap.set(tile,{x:sx,y:sy,scale:.5,opacity:0,rotation:-8});gsap.set(shards,{opacity:0});
  tl=gsap.timeline();
  tl.to(app,{scale:.9,filter:'blur(7px) brightness(.55)',duration:.9,ease:'expo.inOut'},0)
    .to(overlay,{opacity:1,duration:.5,ease:'power1.out'},.1)
    .to(tile,{opacity:1,scale:1,duration:.35,ease:'power2.out'},.25)
    .to(tile,{x:0,y:0,scale:1.15,rotation:0,duration:.8,ease:'power3.inOut'},.4)
    .to(tile,{y:-innerHeight*.2,scale:1.35,rotation:10,duration:.9,ease:'power3.out'},1.2)
    .to(tile,{rotation:-6,duration:.5,ease:'sine.inOut',yoyo:true,repeat:1},1.9)
    .to(tile,{x:'+=4',duration:.05,yoyo:true,repeat:9,ease:'none'},2.0)
    .to(tile,{scale:1.7,duration:.35,ease:'power4.in'},2.45)
    .add(()=>{
      gsap.set(tile,{opacity:0});
      stopConfetti=confetti(canvas,{y:.4});
      gsap.set(shards,{opacity:1,y:-innerHeight*.2});
      shards.querySelectorAll('.cel-shard').forEach((s,i)=>{const a=(i/14)*Math.PI*2+Math.random()*.4,d=180+Math.random()*220;gsap.fromTo(s,{x:0,y:0,rotation:0,opacity:1,scale:1},{x:Math.cos(a)*d,y:Math.sin(a)*d+60,rotation:Math.random()*540-270,opacity:0,scale:.2,duration:1.1,ease:'power3.out'});});
      gsap.fromTo(ring,{opacity:.9,scale:.2,y:-innerHeight*.2},{opacity:0,scale:6,duration:1.1,ease:'expo.out'});
      gsap.fromTo(flash,{opacity:.85},{opacity:0,duration:.8,ease:'power2.out'});
    },2.8)
    .to(card,{opacity:1,y:0,scale:1,duration:.9,ease:'back.out(1.5)'},3.05)
    .from(medal,{scale:.3,rotation:-25,duration:.8,ease:'elastic.out(1,.55)'},3.2)
    .from(card.querySelectorAll('.cel-eyebrow,.cel-title,.cel-lines li,.cel-actions'),{y:16,opacity:0,stagger:.09,duration:.5,ease:'power2.out'},3.3)
    .add(()=>keep.focus({preventScroll:true}),3.8);
  /* a tap anywhere on the dim backdrop skips ahead to the reward */
  overlay.addEventListener('click',(e)=>{if(e.target===overlay||e.target===glow||e.target===canvas)if(tl&&tl.time()<3.1)tl.seek(3.05);});
}
