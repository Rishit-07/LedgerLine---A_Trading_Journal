/* Admin-approved payments and grants are claimed by the signed-in recipient,
   once across devices. Start after the workspace mounts, never from a link or a bell click. */
import { settledPaymentSummary } from '../billing/offer.js';
import { planCelebrationSessionKey,showPlanCelebration } from '../billing/celebration-flow.js';

const inFlight=new Map();

async function waitForClearStage() {
  const available=()=>!document.hidden && !document.querySelector('dialog[open]');
  if(available())return true;
  return new Promise(resolve=>{
    const observer=new MutationObserver(check);
    const leave=()=>finish(false);
    function finish(value){
      observer.disconnect();
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('pagehide',leave);
      resolve(value);
    }
    function check(){if(available())finish(true);}
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
    document.addEventListener('visibilitychange',check);
    window.addEventListener('pagehide',leave,{once:true});
    check();
  });
}

function step(open) {
  return new Promise(resolve=>{
    let cancelled=false;
    const dialog=open(()=>resolve(!cancelled));
    dialog.addEventListener('cancel',()=>{cancelled=true;},{once:true});
  });
}

export async function playPendingPlanCelebration({user,request,refresh=false}) {
  const active=inFlight.get(user.uid);
  if(active) {
    if(!refresh)return active;
    // A grant can be saved while the initial check is still in flight.
    // Wait for that check (and any open ceremony) before claiming again.
    await active;
    return playPendingPlanCelebration({user,request,refresh:true});
  }
  const key=planCelebrationSessionKey(user.uid);
  try{if(!refresh&&sessionStorage.getItem(key))return;}catch{ /* server still deduplicates */ }
  const run=(async()=>{
    try{
      if(!await waitForClearStage())return;
      const {event}=await request('/api/billing/celebration','POST',{});
      if(!event){try{sessionStorage.setItem(key,'1');}catch{}return;}
      const [{planReadyScreen},{receiptSheet,accessConfirmationSheet},paymentMotion]=await Promise.all([
        import('../billing/plan-ready.js'),
        import('../billing/receipt.js'),
        event.kind==='paid'?import('../../components/confirmation-motion.js'):null,
      ]);
      if(!await waitForClearStage())return;
      await showPlanCelebration(event,{
        paymentConfirmed:()=>step(done=>paymentMotion.showPaymentSuccess({
          paymentId:event.payment.id ?? event.payment.invoice_id, summary:settledPaymentSummary(event.payment),
          actionLabel:'Continue', viewReceipt:done, onDismiss:done,
        })),
        planReady:(plan,features,until)=>step(done=>planReadyScreen(plan,features,done,until)),
        receipt:payment=>step(done=>receiptSheet(payment,{request,onClose:done})),
        accessNote:event=>step(done=>accessConfirmationSheet(event,{onClose:done})),
      });
      try{sessionStorage.setItem(key,'1');}catch{}
    }catch{ /* the workspace remains available even if the ceremony fails */ }
  })();
  inFlight.set(user.uid,run);
  try{await run;}
  finally{inFlight.delete(user.uid);}
}
