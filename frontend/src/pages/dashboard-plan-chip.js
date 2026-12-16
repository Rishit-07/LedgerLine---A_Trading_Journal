import { getPlanSnapshot,PLAN_SNAPSHOT } from '../features/billing/plan-snapshot.js';
import './dashboard-plan-chip.css';

export const dashboardPlanChip = '<div data-dash-plan-chip class="dash-plan-chip" hidden><a href="/subscriptions" aria-describedby="dashboard-plan-status"><span data-plan-chip-art aria-hidden="true"></span><span data-plan-chip-action></span><b data-plan-chip-short aria-hidden="true"></b></a><span id="dashboard-plan-status" data-plan-chip-label></span></div>';

let spotlightShown = false;
const day=86_400_000;
const date=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
export function dashboardPlanChipState({plan,activeUntil},now=Date.now()) {
 if(plan==='free')return {plan,label:'Free plan',action:'Explore Pro',href:'/subscriptions?plan=pro'};
 if(!['pro','mentor'].includes(plan))return null;
 const name=plan==='mentor'?'Mentor':'Pro';
 const expires=Date.parse(activeUntil);
 const near=Number.isFinite(expires)&&expires>now&&expires-now<=7*day;
 return {plan,label:near?name+' ends '+date.format(expires):name+' active',
  action:near?'Extend '+name:'Manage plan',href:'/subscriptions?plan='+plan};
}

export function bindDashboardPlanChip(page,{uid,plan,activeUntil,signal}) {
 const chip=page.querySelector('[data-dash-plan-chip]');
 if(!chip||!uid||signal?.aborted)return;
 const label=chip.querySelector('[data-plan-chip-label]'),link=chip.querySelector('a'), art=chip.querySelector('[data-plan-chip-art]');
 let serial=0,prior;
 const fallback={plan,activeUntil};
 function paint(){
  const state=dashboardPlanChipState(getPlanSnapshot(uid,fallback));
  chip.hidden=!state;
  if(!state)return;
  label.textContent=state.label;
  link.href=state.href;
  const action=link.querySelector('[data-plan-chip-action]');
  action.textContent=state.action;
  link.querySelector('[data-plan-chip-short]').textContent=state.plan==='mentor'?'Mentor':'Pro';
  link.title=state.action;
  if(state.plan==='free'&&!spotlightShown){
   spotlightShown=true;
   chip.classList.add('dash-plan-spotlight');
  }
  if(state.plan!=='free')chip.classList.remove('dash-plan-spotlight');
  if(prior===state.plan)return;
  const current=++serial;
  const animateChange=Boolean(prior);
  prior=state.plan;
  chip.dataset.plan=state.plan;
  void import('../features/billing/plan-prompt-mascot.js').then(({planPromptMascot})=>{
   if(serial!==current||!chip.isConnected||signal?.aborted)return;
   art.replaceChildren(planPromptMascot(state.plan));
   if(animateChange&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    art.animate?.([{transform:'rotate(-9deg) scale(.86)'},{transform:'rotate(3deg) scale(1.05)'},{transform:'none'}],{duration:390,easing:'ease-out'});
   }
  }).catch(()=>{});
 }
 const changed=e=>{if(e.detail?.uid===uid)paint();};
 document.addEventListener(PLAN_SNAPSHOT,changed,{signal});
 paint();
}
