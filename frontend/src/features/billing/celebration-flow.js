const PRO=['Trade replay chart','Mistake lab tags','AI reports and monthly reviews','MetaTrader live sync'];
const FEATURES={pro:PRO,mentor:[...PRO,'Private mentor spaces with free student seats','Announcements and cohort view']};

export const planCelebrationSessionKey = uid => 'ledgerline:plan-celebration-checked:'+uid;

export async function showPlanCelebration(event,{paymentConfirmed,planReady,receipt,accessNote}) {
  if(!event || !Object.hasOwn(FEATURES,event.plan) || !['paid','grant','credited'].includes(event.kind))return false;
  const plan=event.plan;
  const name=plan==='mentor'?'Mentor':'Pro';
  // Defensive fallback: an approval without a matching real invoice is never shown as a successful payment.
  const paid=event.kind==='paid' && Boolean(event.payment?.invoice_id) && event.payment.plan===plan && !event.payment.refunded;
  if(paid && await paymentConfirmed(name)===false)return true;
  if(await planReady(plan,FEATURES[plan],event.activeUntil)===false)return true;
  if(paid) await receipt(event.payment);
  else await accessNote({...event,kind:event.kind==='grant'?'grant':'credited'});
  return true;
}
