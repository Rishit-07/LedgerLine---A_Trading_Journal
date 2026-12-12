import {featureForMoment} from './plan-prompt-features.js';

export const PLAN_PROMPT_ACTIVITY = 'ledgerline:plan-prompt-activity';
const key = uid => 'ledgerline:plan-prompt-activity:'+uid;

export function completedPlanPromptMoment(path,method,body,data){
  if(method !== 'POST')return null;
  if(['/api/metatrader','/api/broker-csv'].includes(path) && body?.action === 'import' && Number(data?.imported)>0)return 'import';
  if(path === '/api/streak/review' && typeof body?.tradeId==='string' && Number.isInteger(data?.level))return 'review';
  if(path==='/api/workspace?page=coach' && !body?.action && typeof data?.answer==='string' && data.answer.trim())return 'coach';
  if(path==='/api/workspace?page=mistake' && body?.action==='ai-insight' && data && !data.unavailable)return 'habit';
  if(path==='/api/workspace?page=mistake' && typeof data?.kind==='string' && data.tradeId)return 'mistake';
  if(path==='/api/workspace?page=replay' && body?.action==='ai-review' && data && !data.unavailable)return 'replay-review';
  if(path==='/api/workspace?page=replay' && !body?.action && typeof data?.lesson==='string')return 'review';
  if(path==='/api/ai/report' && data && !data.unavailable && !data.insufficient_data)return 'report';
  return null;
}

export function recordPlanPromptActivity(uid,kind){
  if(!uid || !Object.hasOwn(featureForMoment,kind))return;
  try{
    const event={kind,at:Date.now()};
    localStorage.setItem(key(uid),JSON.stringify(event));
    document.dispatchEvent(new CustomEvent(PLAN_PROMPT_ACTIVITY,{detail:{uid}}));
  }catch{ /* no persistence means no promotional prompts */ }
}

export function readPlanPromptActivity(uid,now=Date.now()){
  try{
    const data=JSON.parse(localStorage.getItem(key(uid))??'null');
    return Object.hasOwn(featureForMoment,data?.kind) && Number.isFinite(data.at) && data.at<=now ? data:null;
  }catch{return null;}
}
