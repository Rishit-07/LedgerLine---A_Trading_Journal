const blockers='dialog[open],.ll-pg,.dashboard-tour,[data-claiming-dashboard-tour],[data-two-step-welcome-pending],.ck.is-open,[data-trade-import-overlay]';

// Don't consume a server notice from a hidden tab, during a tour, or while
// someone is typing. After the claim, wait again if another screen opened.
export function nudgeMentorDecision(page,{request,signal,onRetry}={}) {
 if(!request||!page.isConnected||signal?.aborted)return;
 page.dataset.mentorDecisionPending='';
 let busy=false,stopped=false,decision,open;
 const canShow=()=>page.isConnected&&!signal?.aborted&&!document.hidden&&
  !document.documentElement.hasAttribute('data-page-loading')&&!document.querySelector(blockers)&&
  !document.activeElement?.matches('input,textarea,select,[contenteditable=true]');
 const observer=new MutationObserver(()=>{void attempt();});
 const changed=()=>queueMicrotask(attempt);
 const stop=()=>{
  stopped=true;observer.disconnect();delete page.dataset.mentorDecisionPending;
  document.removeEventListener('visibilitychange',changed);
  document.removeEventListener('focusout',changed);
  signal?.removeEventListener('abort',stop);
 };
 async function attempt(){
  if(stopped||busy)return;
  if(!page.isConnected||signal?.aborted){stop();return;}
  if(!canShow())return;
  busy=true;
  try{
   if(!open)({openMentorDecision:open}=await import('./mentor-decision-card.js'));
   if(stopped||!canShow())return;
   if(decision===undefined){
    const response=await request('/api/mentor-verification','POST',{action:'claim_decision'});
    decision=response?.decision??null;
   }
   if(stopped||!page.isConnected||!decision){stop();return;}
   if(canShow()&&open(decision,{signal,onRetry}))stop();
  }catch{stop();}finally{busy=false;}
 }
 observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,
  attributeFilter:['open','data-page-loading','data-claiming-dashboard-tour','data-two-step-welcome-pending']});
 document.addEventListener('visibilitychange',changed);
 document.addEventListener('focusout',changed);
 signal?.addEventListener('abort',stop,{once:true});
 changed();
}
