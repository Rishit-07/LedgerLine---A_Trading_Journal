import { animate } from 'motion/mini';
import {planPromptMascot} from './plan-prompt-mascot.js';
import {PLAN_PROMPT_FEATURES} from './plan-prompt-features.js';
import { node,button } from '../../pages/workspace-ui.js';
import { playHaptic } from '../../haptics.js';
import { playUiSound } from '../../ui-sounds.js';
import './plan-prompt.css';
export {nextPlanPromptCard} from './plan-prompt-copy.js';

const word=(tag,label,cls)=>node(tag,label,cls);
const arrow='<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10M9 4l4 4-4 4"/></svg>';
const logo='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v3m0 12v3M3 16h5m8 0h5"/><rect x="9" y="6" width="6" height="12" rx="2" fill="currentColor" stroke="none"/></svg>';
const date = new Intl.DateTimeFormat(undefined,{dateStyle:'medium'});

function featureRows(feature){
  const data=feature.rows;
  const table=word('table','','plan-prompt-table');
  const header=table.createTHead().insertRow();
  for(const label of [feature.label,'Free','Pro']){
    const th=word('th',label);th.scope='col';header.append(th);
  }
  const body=table.createTBody();
  for(const [label,free,pro] of data){
    const row=body.insertRow(),th=word('th',label);th.scope='row';row.append(th,word('td',free),word('td',pro));
  }
  return table;
}

export function openPlanPrompt(decision,{plan,activeUntil,signal,card}={}){
  if(!decision || signal?.aborted || document.hidden || document.querySelector('dialog[open]'))return null;
  const paid=decision.kind==='renewal';
  if(!paid&&decision.kind!=='free')return null;
  const expiry=Date.parse(activeUntil);
  if(paid&&(!['pro','mentor'].includes(plan)||!Number.isFinite(expiry)||expiry<=Date.now()))return null;
  const name=plan==='mentor'?'Mentor':'Pro';
  const feature=PLAN_PROMPT_FEATURES[decision.variant]??PLAN_PROMPT_FEATURES['mt5-sync'];
  const dialog=word('dialog','','plan-prompt');
  dialog.dataset.variant=decision.variant;
  dialog.setAttribute('aria-labelledby','plan-prompt-title');
  dialog.setAttribute('aria-describedby','plan-prompt-detail');
  const paper=word('article','','plan-prompt-paper');
  if(card?.ink)paper.dataset.ink=card.ink;
  const head=word('header','','plan-prompt-mast');
  const brand=word('span','','plan-prompt-brand');
  brand.innerHTML=logo;
  brand.append(document.createTextNode('Ledgerline'));
  const close=button('',()=>dialog.close());
  close.setAttribute('aria-label','Close');close.className='plan-prompt-close';
  close.innerHTML='<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m5 5 10 10m0-10L5 15"/></svg>';
  head.append(brand,close);
  const hero=word('div','','plan-prompt-hero');
  const copy=word('div');
  const caption=paid?'Subscription notice':feature.label+' · Free plan';
  const title=word('h2',card?.headline?.replace('{plan}',name)??(paid?'Your '+name+' plan is ending.':feature.headline));
  title.id='plan-prompt-title';
  copy.append(word('p',caption,'plan-prompt-meta'),title);
  hero.append(copy,planPromptMascot(paid?plan:'free'));
  const message=paid
    ? decision.daysLeft===1?'Last day of this paid period. Extend if you want to keep your '+name+' tools.':'Extend '+name+' to keep your paid tools.'
    : feature.detail;
  const details=word('p',message,'plan-prompt-details');details.id='plan-prompt-detail';
  const quote=card?.line??(paid?'A heads-up, not a countdown clock.':'Your journal stays on Free.');
  paper.append(head,hero,details);
  if(paid){
    const rail=word('div','','plan-prompt-expiry');
    const dates=word('div');dates.append(word('span','Paid through','plan-prompt-meta'),word('strong',date.format(expiry)));
    const days=word('span',decision.daysLeft===1?'1 day left':decision.daysLeft+' days left','plan-prompt-stamp');
    rail.append(dates,days);paper.append(rail);
  }else paper.append(featureRows(feature));
  const botLine=word('p','','plan-prompt-quote');
  botLine.append(word('strong','Ledger: '),document.createTextNode(quote));
  paper.append(botLine,word('p',paid?'No automatic renewal. Your journal and trades stay on Free.':'Your journal and risk controls stay on Free.','plan-prompt-note'));
  const actions=word('footer','','plan-prompt-actions');
  const later=button(paid?'Not now':'Keep Free',()=>dialog.close());
  later.className='btn btn-ghost';
  later.autofocus=true;
  const go=word('a',paid?'Extend '+name:'View Pro','btn btn-primary');
  go.href='/subscriptions?plan='+(paid?plan:'pro');
  go.insertAdjacentHTML('beforeend',arrow);
  go.addEventListener('click',()=>dialog.close());
  actions.append(later,go);paper.append(actions);dialog.append(paper);
  const previous=document.activeElement;
  const onAbort=()=>{if(dialog.open)dialog.close();};
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let animation,artMotion,stampMotion,quietTimer;
  dialog.addEventListener('close',()=>{
    animation?.cancel();artMotion?.cancel();stampMotion?.cancel();clearTimeout(quietTimer);
    signal?.removeEventListener('abort',onAbort);dialog.remove();
    if(!signal?.aborted)previous?.focus?.({preventScroll:true});
  },{once:true});
  signal?.addEventListener('abort',onAbort,{once:true});
  dialog.onclick=(e)=>{if(e.target===dialog)dialog.close();};
  document.body.append(dialog);
  dialog.showModal();
  if(!reduce){
    animation=animate(paper,{opacity:[.3,1],transform:['translateY(18px) scale(.99)','translateY(0) scale(1)']},{duration:.4,ease:[.22,.72,.27,1]});
    artMotion=animate(paper.querySelector('.plan-prompt-art'),{transform:['translateY(6px) rotate(-6deg)','translateY(-1px) rotate(3deg)','translateY(0) rotate(0)']},{duration:.49,ease:[.22,.72,.27,1]});
    const stamp=paper.querySelector('.plan-prompt-stamp');
    if(stamp)stampMotion=animate(stamp,{opacity:[0,1],transform:['rotate(-7deg) scale(1.12)','rotate(-5deg) scale(1)']},{delay:.14,duration:.23,ease:'easeOut'});
  }
  quietTimer=setTimeout(()=>{
    if(!dialog.open||document.hidden||signal?.aborted)return;
    playHaptic('planPrompt');
    void playUiSound('planPrompt');
  },reduce?0:230);
  return dialog;
}
