import {PLAN_PROMPT_FEATURES} from './plan-prompt-features.js';
import { selectPlanPrompt,rememberPlanPrompt } from './plan-prompt-policy.js';
import { PLAN_PROMPT_ACTIVITY,readPlanPromptActivity } from './plan-prompt-activity.js';
import {getPlanSnapshot,PLAN_SNAPSHOT} from './plan-snapshot.js';
import {TWO_STEP_WELCOME_SETTLED} from '../../two-step-nudge.js';

const RECENT=24*60*60*1000;
const PREFIX='ledgerline:dashboard-plan-prompt:';

export function bindDashboardPlanPrompt(page,{uid,plan,activeUntil,signal}){
  if(!uid || !['free','pro','mentor'].includes(plan) || signal?.aborted)return;
  const key=PREFIX+uid;
  let enteredBefore=false,loaded=false;
  const fallback={plan,activeUntil};
  const read=()=>{try {return JSON.parse(localStorage.getItem(key)||'{}')??{};}catch{return null;}};
  const write=(state)=>{try{localStorage.setItem(key,JSON.stringify(state));return true;}catch{return false;}};
  const initial=read();
  if(!initial)return;
  enteredBefore=initial.entered===true;
  if(!write({...initial,entered:true}))return;
  let timer,attempts=0;
  const canShow=()=>page.isConnected && !signal?.aborted && !document.hidden && !page.hasAttribute('data-two-step-welcome-pending') && !page.hasAttribute('data-mentor-decision-pending') && !document.querySelector('dialog[open],.ll-pg,.dashboard-tour,[data-claiming-dashboard-tour],.ck.is-open,[data-trade-import-overlay]') &&
    !document.documentElement.hasAttribute('data-page-loading') && !document.activeElement?.matches('input,select,textarea,[contenteditable="true"]');

  function eligibility(){
    if(location.pathname!=='/dashboard' || location.hash && location.hash!=='#overview')return null;
    const state=read();
    if(!state)return null;
    const current=getPlanSnapshot(uid,fallback);
    const now=Date.now(),activity=readPlanPromptActivity(uid,now);
    const fresh=current.plan==='free'&&activity&&now-activity.at<RECENT&&state.usedActivityAt!==activity.at;
    const moment=fresh?activity.kind:'dashboard';
    const decision=selectPlanPrompt({...current,moment,now,history:state.history,hasEnteredBefore:enteredBefore,hasPriorActivity:Boolean(activity)});
    if(!decision)return null;
    return {state,now,decision,moment,current,activity:fresh?activity:null};
  }
  async function attempt(){
    if(loaded||!page.isConnected||signal?.aborted||document.hidden||!eligibility())return;
    if(!canShow()){
      if(attempts++<8)timer=setTimeout(attempt,1800);
      return;
    }
    const {openPlanPrompt,nextPlanPromptCard}=await import('./plan-prompt-card.js').catch(()=>({}));
    const draw=()=>{
      const ready=eligibility();
      if(!ready||!canShow()||loaded||!openPlanPrompt||!nextPlanPromptCard)return;
      const {state,now,decision,activity,current}=ready;
      const context=decision.kind==='renewal'?'renewal':PLAN_PROMPT_FEATURES[decision.variant].moment;
      const card=nextPlanPromptCard(context,state.cards?.[context]);
      const dialog=openPlanPrompt(decision,{...current,signal,card});
      if(!dialog)return;
      loaded=true;
      write({...state,entered:true,usedActivityAt:activity?.at??state.usedActivityAt,
        history:rememberPlanPrompt(state.history,decision,now),cards:{...state.cards,[context]:card.index}});
    };
    // Tabs on the same browser cannot win the same prompt as they open together.
    if(navigator.locks?.request)await navigator.locks.request(key,{ifAvailable:true},lock=>{if(lock)draw();}).catch(()=>{});
    else draw();
  }
  function schedule(e){
    if(e?.detail?.uid && e.detail.uid!==uid)return;
    if(document.hidden||loaded||signal?.aborted)return;
    clearTimeout(timer);attempts=0;
    // Let the dashboard and any first-run or import confirmation finish first.
    timer=setTimeout(attempt,2200);
  }
  document.addEventListener('visibilitychange',schedule,{signal});
  document.addEventListener(PLAN_PROMPT_ACTIVITY,schedule,{signal});
  document.addEventListener(PLAN_SNAPSHOT,schedule,{signal});
  document.addEventListener(TWO_STEP_WELCOME_SETTLED,schedule,{signal});
  signal?.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  schedule();
}
