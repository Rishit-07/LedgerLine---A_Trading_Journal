export const PLAN_SNAPSHOT='ledgerline:plan-snapshot';
const snapshots=new Map();
const plans=new Set(['free','pro','mentor']);

export function getPlanSnapshot(uid,fallback){
 return snapshots.get(uid)??fallback;
}

export function publishPlanSnapshot(uid,plan,activeUntil){
 if(!uid||!plans.has(plan))return;
 const next={plan,activeUntil:plan==='free'?null:activeUntil??null};
 const previous=snapshots.get(uid);
 if(previous?.plan===next.plan&&previous.activeUntil===next.activeUntil)return;
 snapshots.set(uid,next);
 document.dispatchEvent(new CustomEvent(PLAN_SNAPSHOT,{detail:{uid,...next}}));
}
