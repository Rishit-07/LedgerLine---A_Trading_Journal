import {gsap} from 'gsap';
import {node,formatDate} from '../../pages/workspace-ui.js';
import './ready.css';

/* Plan reveal for Pro and Mentor. Quiet on purpose: one card settles into the light, one sheen crosses it, a little gold dust
   rises, then the real features are listed. Nothing here grants access; the plan already exists on the server. */
export function planReadyScreen(plan,features,done,until=null){
 const dialog=node('dialog','','plan-ready');
 dialog.setAttribute('aria-label','Your plan is ready');
 const glow=node('div','','pr-light'),stage=node('div','','pr-stage');
 const card=node('div','','pr-card ll-card-surface');
 const name=plan==='mentor'?'Mentor':'Pro';
 const foot=node('span',until?'Active until '+formatDate(until):'Active now','pr-foot');
 card.append(node('small','Ledgerline'),node('i','','br-chip'),node('strong',name),foot,node('i','','pr-shine'));
 const title=node('h2');for(const word of ['You','are','on',name])title.append(node('span',word+' '));
 const caption=node('p','Your workspace is ready.','pr-caption'),list=node('ul','','pr-list'),actions=node('div','','pr-actions');
 for(const feature of features){
  const row=node('li',feature),tick=node('i','','pr-check');tick.setAttribute('aria-hidden','true');row.prepend(tick);list.append(row);
 }
 const dust=node('canvas','','pr-dust');dust.width=720;dust.height=520;
 const ctx=dust.getContext('2d'),burst={progress:0};
 const grains=Array.from({length:34},(_,i)=>({x:90+((i*97)%540),y:300+((i*53)%120),r:.8+(i%4)*.45,rise:90+(i%7)*34,drift:((i%5)-2)*14,delay:(i%6)*.05,hue:['#f1e3bf','#ffffff','#c9b17f'][i%3]}));
 function drawDust(){
  const t=burst.progress;ctx.clearRect(0,0,720,520);
  for(const g of grains){
   const k=Math.min(1,Math.max(0,(t-g.delay)/(1-g.delay)));
   ctx.globalAlpha=Math.sin(Math.PI*k)*.85;ctx.fillStyle=g.hue;
   ctx.beginPath();ctx.arc(g.x+g.drift*k,g.y-g.rise*k,g.r,0,6.283);ctx.fill();
  }
 }
 stage.append(card,dust);
 const proceed=node('button','Continue','btn btn-primary subscription-cta');proceed.type='button';proceed.onclick=()=>dialog.close();
 actions.append(proceed);dialog.append(glow,stage,title,caption,list,actions);
 document.body.append(dialog);dialog.showModal();
 let timeline,float,start,deadline;
 function play(){
  clearTimeout(deadline);timeline?.kill();start=performance.now();actions.inert=true;
  timeline=gsap.timeline({onComplete:()=>{actions.inert=false;proceed.focus({preventScroll:true});}});
  deadline=setTimeout(()=>timeline.progress(1),3900);
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){timeline.fromTo(dialog,{opacity:0},{opacity:1,duration:.18});return;}
  timeline.fromTo(glow,{opacity:0,scale:.7},{opacity:1,scale:1,duration:1.3,ease:'power2.out'},0)
   .fromTo(card,{y:70,scale:.86,rotationX:30,rotationY:-26,rotationZ:-6,opacity:0,filter:'blur(10px)'},{y:0,scale:1,rotationX:8,rotationY:-10,rotationZ:-3,opacity:1,filter:'blur(0px)',duration:1.5,ease:'power4.out'},.12)
   .fromTo(card.lastChild,{xPercent:-170},{xPercent:190,duration:.95,ease:'power2.inOut'},1.05)
   .fromTo(burst,{progress:0},{progress:1,duration:1.5,ease:'none',onUpdate:drawDust,immediateRender:false},1.1)
   .fromTo(title.children,{y:18,opacity:0,filter:'blur(6px)'},{y:0,opacity:1,filter:'blur(0px)',stagger:.06,duration:.5,ease:'power3.out'},1.4)
   .fromTo(caption,{opacity:0},{opacity:1,duration:.4},1.8)
   .fromTo(list.children,{y:10,opacity:0},{y:0,opacity:1,stagger:.08,duration:.4,ease:'power2.out'},1.95)
   .fromTo(list.querySelectorAll('.pr-check'),{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0 0% 0 0)',duration:.2,stagger:.08},2.1)
   .fromTo(actions,{y:12,opacity:0},{y:0,opacity:1,duration:.4},2.15+features.length*.08);
  // Once settled the card breathes very slightly, like a card resting in light.
  timeline.add(()=>{float=gsap.to(card,{y:-3,duration:2.4,ease:'sine.inOut',yoyo:true,repeat:-1});},1.7);
 }
 dialog.onclick=e=>{if(actions.inert&&performance.now()-start>1000&&!actions.contains(e.target))timeline.progress(1);};
 card.onpointermove=e=>{if(actions.inert||!matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches)return;const r=card.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;gsap.to(card,{rotationY:-10+(x-.5)*22,rotationX:8-((e.clientY-r.top)/r.height-.5)*14,duration:.4,overwrite:'auto'});card.style.setProperty('--light',Math.round(x*100)+'%');};
 dialog.addEventListener('close',()=>{clearTimeout(deadline);timeline?.kill();float?.kill();dialog.remove();done();},{once:true});play();
 return dialog;
}
