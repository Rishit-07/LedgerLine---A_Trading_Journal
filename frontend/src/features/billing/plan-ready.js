import {gsap} from 'gsap';
import {node,formatDate} from '../../pages/workspace-ui.js';
import './ready.css';

export function planReadyScreen(plan,features,done,until=null){
 const dialog=node('dialog','','plan-ready');
 dialog.setAttribute('aria-label','Your plan is ready');
 const glow=node('div','','pr-light'),wipe=node('div','','pr-wipe'),stage=node('div','','pr-stage');
 const flare=node('i','','pr-flare'),bloom=node('div','','pr-bloom'),rays=node('div','','pr-rays');
 const waves=Array.from({length:3},()=>node('i','','pr-wave'));
 const card=node('div','','pr-card ll-card-surface');
 const name=plan==='mentor'?'Mentor':'Pro';
 card.append(node('small','Ledgerline'),node('strong',name),node('i','','pr-shine'));
 const title=node('h2');for(const word of ['You','are','on',name]){const mask=node('span','','pr-word');mask.append(node('span',word));title.append(mask,document.createTextNode(' '));}
 const caption=node('p',until?'Your workspace is ready. Active until '+formatDate(until)+'.':'Your workspace is ready.'),chips=node('div','','pr-chips'),actions=node('div','','pr-actions');
 for(const feature of features){
  const chip=node('span',feature),tick=node('i','','pr-check');tick.setAttribute('aria-hidden','true');chip.prepend(tick);chips.append(chip);
 }
 const confetti=node('canvas','','pr-confetti');confetti.width=1360;confetti.height=880;
 const ctx=confetti.getContext('2d'),burst={progress:0},COLORS=['#e9d9b4','#ffffff','#b8a077','#8a8a8f'];
 const bits=Array.from({length:64},(_,i)=>{const a=i*2.39996+.3,speed=170+(i*37%11)*34,k=2.2+(i%5)*.35;return{vx:Math.cos(a)*speed,vy:Math.sin(a)*speed-70,k,spin:(i%2?1:-1)*(4+i%7),flip:3+i%5,w:3+(i%3),h:7+(i%4)*2,color:COLORS[i%4],thin:i%3===0};});
 function drawBurst(){
  const t=burst.progress*1.15;ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,680,440);
  for(const b of bits){
   const e=1-Math.exp(-b.k*t),x=b.vx*e/b.k,y=b.vy*e/b.k+380*(t/b.k-e/(b.k*b.k));
   ctx.save();ctx.globalAlpha=Math.max(0,Math.min(1,(1-burst.progress)*2.4));ctx.translate(340+x,220+y);
   ctx.rotate(b.spin*t);ctx.scale(1,Math.cos(b.flip*t*3));ctx.fillStyle=b.color;ctx.fillRect(-b.w/2,-b.h/2,b.w,b.h);
   if(b.thin)ctx.fillRect(-.8,-11,1.6,22);ctx.restore();
  }
 }
 stage.append(...waves,flare,card,confetti);
 const proceed=node('button','Continue','btn btn-primary subscription-cta');proceed.type='button';proceed.onclick=()=>dialog.close();
 actions.append(proceed);dialog.append(glow,bloom,rays,wipe,stage,title,caption,chips,actions);
 document.body.append(dialog);dialog.showModal();
 let timeline,start,deadline,audio;
 function chime(){
  try{
   audio??=new AudioContext();if(audio.state!=='running')return;
   const now=audio.currentTime,out=audio.createGain();out.gain.value=.5;out.connect(audio.destination);
   const tone=(f,at,len,v)=>{const o=audio.createOscillator(),g=audio.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(0,now+at);g.gain.linearRampToValueAtTime(v,now+at+.01);g.gain.exponentialRampToValueAtTime(.0001,now+at+len);o.connect(g).connect(out);o.start(now+at);o.stop(now+at+len+.05);};
   tone(62,1.7,.5,.5);tone(1318,1.78,1.1,.07);tone(1976,1.86,1.2,.05);
  }catch{/* sound is optional */}
 }
 function play(){
  clearTimeout(deadline);timeline?.kill();start=performance.now();actions.inert=true;
  timeline=gsap.timeline({onComplete:()=>{actions.inert=false;proceed.focus({preventScroll:true});}});
  deadline=setTimeout(()=>timeline.progress(1),3900);
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){timeline.fromTo(dialog,{opacity:0},{opacity:1,duration:.18});return;}
  const q=gsap.utils.selector(dialog),words=q('.pr-word > span'),checks=q('.pr-check');
  timeline.fromTo(glow,{opacity:1,scale:.1},{opacity:0,scale:4,duration:.8,ease:'power2.out'},0)
   .fromTo(wipe,{clipPath:'circle(0%)',scaleY:1},{clipPath:'circle(100%)',duration:.6,ease:'power3.inOut'},0)
   .to(wipe,{scaleY:0,duration:.36,ease:'power2.in'},.53)
   .fromTo(stage,{filter:'blur(10px)'},{filter:'blur(0px)',duration:.7,ease:'power2.out'},.58)
   .fromTo(card,{y:-150,scale:.2,rotationY:-734,rotationZ:16,opacity:0},{y:0,scale:1.13,rotationY:-14,rotationX:14,rotationZ:-4,opacity:1,duration:1.15,ease:'power3.out'},.58)
   .to(card,{scale:1,duration:.4,ease:'elastic.out(1,.6)'},1.73)
   .fromTo(stage,{y:0},{y:12,duration:.08,ease:'power2.out',yoyo:true,repeat:1},1.7)
   .fromTo(bloom,{opacity:0,scale:.4},{opacity:1,scale:1,duration:.9,ease:'expo.out'},1.68)
   .to(bloom,{opacity:.45,duration:1.6,ease:'power2.inOut'},2.6)
   .fromTo(rays,{opacity:0,rotationZ:-8,scale:.7},{opacity:1,rotationZ:14,scale:1.15,duration:2.6,ease:'power2.out'},1.72)
   .to(rays,{opacity:.55,duration:1.2,ease:'power1.inOut'},3)
   .fromTo(stage,{scale:1.1},{scale:1,duration:1.9,ease:'power2.out'},1.75)
   .fromTo(flare,{scaleX:0,opacity:.95},{scaleX:1,opacity:0,duration:.75,ease:'expo.out'},1.72)
   .fromTo(waves,{scale:.3,opacity:.7},{scale:2.1,opacity:0,duration:.9,stagger:.09,ease:'power2.out'},1.65)
   .fromTo(card.lastChild,{xPercent:-160},{xPercent:180,duration:.8,ease:'power2.inOut'},1.78)
   .fromTo(burst,{progress:0},{progress:1,duration:1.1,ease:'none',onUpdate:drawBurst},1.75)
   .fromTo(words,{yPercent:115,opacity:0,filter:'blur(6px)'},{yPercent:0,opacity:1,filter:'blur(0px)',stagger:.08,duration:.5,ease:'power3.out'},2.02)
   .fromTo(caption,{opacity:0,y:6,filter:'blur(4px)'},{opacity:1,y:0,filter:'blur(0px)',duration:.4,ease:'power2.out'},2.45)
   .fromTo(chips.children,{scale:.8,opacity:0,y:8},{scale:1,opacity:1,y:0,stagger:.08,ease:'back.out(2)',duration:.4},2.7)
   .fromTo(checks,{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0 0% 0 0)',duration:.22,stagger:.08,ease:'power1.out'},2.92)
   .fromTo(actions,{y:14,opacity:0},{y:0,opacity:1,duration:.34,ease:'power2.out'},3.45);
  chime();
 }
 dialog.onclick=e=>{if(actions.inert&&performance.now()-start>1000&&!actions.contains(e.target))timeline.progress(1);};
 card.onpointermove=e=>{if(actions.inert||!matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches)return;const r=card.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;gsap.set(card,{rotationY:(x-.5)*28,rotationX:14-(e.clientY-r.top)/r.height*14});card.style.setProperty('--light',Math.round(x*100)+'%');};
 dialog.addEventListener('close',()=>{clearTimeout(deadline);audio?.close?.();timeline?.kill();dialog.remove();done();},{once:true});play();
}