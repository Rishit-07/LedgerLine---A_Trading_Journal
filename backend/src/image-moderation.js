import { claimProviderRequest } from './provider-budget.js';
import sharp from 'sharp';

const MODEL='omni-moderation-latest';
const unavailable=()=>Object.assign(new Error('Image screening is unavailable right now. Please try again.'),{status:503,reason:'image_screening_unavailable'});
const policyDenied=()=>Object.assign(new Error('This image couldn’t be published under our content rules. Choose a different image.'),{status:422,reason:'image_screening_blocked'});
const busy=()=>Object.assign(new Error('Too many image uploads. Wait a moment and try again.'),{status:429,reason:'image_screening_rate_limited'});

export function createImageModerator({env=process.env,fetcher=(...args)=>globalThis.fetch(...args),now=Date.now}={}){
 const mode=()=>env.SHARED_IMAGE_MODERATION?.trim() ||
  (env.NODE_ENV==='production'&&env.OPENAI_MODERATION_API_KEY?.trim()?'openai':'off');
 const active=()=>mode()!=='off';
 let inflight=0;
 const counts=new Map();
 const verify=async(bytes,uid)=>{
  if(!active())return;
  if(mode()!=='openai'||!env.OPENAI_MODERATION_API_KEY?.trim())throw unavailable();
  if(inflight>=4)throw busy();
  const time=now();
  if(counts.size>=5000)for(const [id,entry] of counts)if(time-entry.start>=60_000)counts.delete(id);
  const previous=counts.get(uid);
  if(!previous&&counts.size>=5000)throw busy();
  const entry=previous&&time-previous.start<60_000?previous:{start:time,n:0};
  if(entry.n>=12)throw busy();
  entry.n++;counts.set(uid,entry);
  inflight++;
  let result;
  try{
   await claimProviderRequest('MODERATION');
   const response=await fetcher('https://api.openai.com/v1/moderations',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.OPENAI_MODERATION_API_KEY.trim()},
    body:JSON.stringify({model:MODEL,input:[{
     type:'image_url',image_url:{url:'data:image/jpeg;base64,'+bytes.toString('base64')},
    }]}),
   });
   if(!response.ok)throw unavailable();
   const payload=await response.json();
   if(!Array.isArray(payload.results)||payload.results.length!==1)throw unavailable();
   result=payload.results[0];
  }catch(error){if(error?.code==='provider_budget_exhausted')throw busy();throw unavailable();}
  finally{inflight--;}
  // Enforce only the shared-image sexual-content policy. The overall flag mixes
  // unrelated categories, and some categories don't support image inputs.
  const applies=result?.category_applied_input_types?.sexual;
  if(typeof result?.categories?.sexual!=='boolean'||!Array.isArray(applies)||!applies.includes('image'))throw unavailable();
  if(result.categories.sexual)throw policyDenied();
 };
 return {active,verify};
}

// One startup check with generated artwork only. The health route reads the
// cached outcome and never triggers provider requests.
export function createImageScreeningProbe(moderation) {
 let outcome='not_checked', running;
 return {
  status:()=>moderation.active()?outcome:'off',
  check(){
   if(!moderation.active())return Promise.resolve('off');
   if(running)return running;
   outcome='checking';
   running=(async()=>{
    try {
     const sample=await sharp({create:{width:32,height:32,channels:3,background:'#487eb0'}}).jpeg().toBuffer();
     await moderation.verify(sample,'ledgerline-startup-fixture');
     outcome='ready';
    } catch {
     outcome='unavailable';
    }
    return outcome;
   })();
   return running;
  },
 };
}

const moderator=createImageModerator();
export const imageScreeningProbe=createImageScreeningProbe(moderator);
export const checkSharedImage=(bytes,uid)=>moderator.verify(bytes,uid);

export function createChatImagePreparation({moderation=moderator}={}){
 return async(bytes,uid)=>{
  if(!moderation.active())return null;
  let output;
  try{
   const image=sharp(bytes,{limitInputPixels:16_000_000,failOn:'warning'});
   const metadata=await image.metadata();
   if(!['jpeg','png','webp','gif'].includes(metadata.format)||(metadata.pages??1)>1)throw new Error();
   output=await image.rotate().resize(1800,1800,{fit:'inside',withoutEnlargement:true})
    .flatten({background:'#fff'}).jpeg({quality:86}).toBuffer();
   if(output.length>3*1024*1024)throw new Error();
  }catch{
   throw Object.assign(new Error('Choose a valid still JPG, PNG or WebP image under 3 MB. Animated images aren’t supported with screening.'),{status:415});
  }
  await moderation.verify(output,uid);
  return output;
 };
}
export const prepareScreenedChatImage=createChatImagePreparation();
