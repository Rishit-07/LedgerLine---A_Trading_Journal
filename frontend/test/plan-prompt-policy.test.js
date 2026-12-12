import test from 'node:test';
import assert from 'node:assert/strict';
import { selectPlanPrompt, rememberPlanPrompt } from '../src/features/billing/plan-prompt-policy.js';
import { completedPlanPromptMoment } from '../src/features/billing/plan-prompt-activity.js';
import { nextPlanPromptCard, PLAN_CARD_ANGLES } from '../src/features/billing/plan-prompt-copy.js';

const DAY=86_400_000,today=Date.parse('2026-12-12T12:00:00Z');
const free={plan:'free',now:today,hasEnteredBefore:true,moment:'import'};
test('Free starts only after a real milestone on a returning dashboard',()=>{
 assert.equal(selectPlanPrompt({...free,hasEnteredBefore:false}),null);
 assert.equal(selectPlanPrompt({...free,moment:'login',hasPriorActivity:true}),null);
 assert.equal(selectPlanPrompt({...free,moment:'dashboard',hasPriorActivity:true}),null);
 assert.equal(selectPlanPrompt({...free,moment:'review'}).variant,'trade-replay');
 assert.equal(selectPlanPrompt(free).variant,'mt5-sync');
});
test('Free messages rotate and never bypass milestone or returning-visit cooldowns',()=>{
 const history=JSON.parse(JSON.stringify(rememberPlanPrompt({},selectPlanPrompt(free),today)));
 const event={...free,history};
 assert.equal(selectPlanPrompt({...event,now:today+14*DAY-1}),null);
 assert.equal(selectPlanPrompt({...event,now:today+14*DAY}).variant,'mt5-sync');
 const dashboard={...event,moment:'dashboard',hasPriorActivity:true};
 assert.equal(selectPlanPrompt({...dashboard,now:today+28*DAY-1}),null);
 assert.equal(selectPlanPrompt({...dashboard,now:today+28*DAY}).variant,'trade-replay');
 assert.equal(selectPlanPrompt({...dashboard,hasPriorActivity:false,now:today+90*DAY}),null);
});
test('Pro and Mentor get one reminder on each of the seven days before live expiry',()=>{
 for(const plan of ['pro','mentor']){
  const expiry=today+7*DAY,paid={plan,activeUntil:new Date(expiry),now:today};
  assert.equal(selectPlanPrompt({...paid,now:today-1}),null);
  assert.equal(selectPlanPrompt({...paid,moment:'import'}),null);
  let history={};
  for(let d=0;d<7;d++){
   const now=today+d*DAY,decision=selectPlanPrompt({...paid,now,history});
   assert.equal(decision.daysLeft,7-d);
   assert.equal(decision.key,'renewal:'+expiry+':'+(7-d));
   assert.equal(decision.variant,d<4?'expiry-7':d<6?'expiry-3':'expiry-1');
   history=JSON.parse(JSON.stringify(rememberPlanPrompt(history,decision,now)));
   assert.equal(selectPlanPrompt({...paid,history,now:now+1}),null);
  }
  assert.equal(selectPlanPrompt({...paid,now:expiry,history}),null);
  assert.equal(selectPlanPrompt({...paid,activeUntil:null}),null);
  assert.equal(selectPlanPrompt({...paid,now:expiry,activeUntil:expiry+30*DAY,history}),null);
  assert.equal(selectPlanPrompt({...paid,now:expiry,activeUntil:expiry+7*DAY,history}).daysLeft,7);
 }
});
test('a days-left rollover cannot cause two cards on the same local date',()=>{
 const morning=new Date(2026,11,12,8).getTime(),evening=new Date(2026,11,12,18).getTime();
 const paid={plan:'pro',activeUntil:new Date(2026,11,14,12).getTime()};
 const initial=selectPlanPrompt({...paid,now:morning});
 assert.equal(initial.daysLeft,3);
 assert.equal(selectPlanPrompt({...paid,now:evening}).daysLeft,2);
 const history=rememberPlanPrompt({},initial,morning);
 assert.equal(selectPlanPrompt({...paid,now:evening,history}),null);
 assert.equal(selectPlanPrompt({...paid,now:new Date(2026,11,13,7),history}).daysLeft,2);
 const freeHistory=rememberPlanPrompt({},selectPlanPrompt({...free,now:morning}),morning);
 assert.equal(selectPlanPrompt({...paid,now:evening,history:freeHistory}),null);
});
test('preview, zero rows, non-writes and unrelated tasks do not count as activity',()=>{
 assert.equal(completedPlanPromptMoment('/api/metatrader','POST',{action:'import'},{imported:4}),'import');
 assert.equal(completedPlanPromptMoment('/api/metatrader','POST',{action:'import_check'},{imported:4}),null);
 assert.equal(completedPlanPromptMoment('/api/metatrader','POST',{action:'import'},{duplicates:2,imported:0}),null);
 assert.equal(completedPlanPromptMoment('/api/streak/review','POST',{tradeId:'6'},{level:3}),'review');
 assert.equal(completedPlanPromptMoment('/api/streak/review','GET',{tradeId:'6'},{level:3}),null);
});
test('eight angles each show twenty distinct headlines and lines before looping',()=>{
 assert.equal(PLAN_CARD_ANGLES.length,8);
 for(const kind of PLAN_CARD_ANGLES){
  let previous;
  const heads=new Set(),lines=new Set(),inks=new Set();
  for(let i=0;i<20;i++){
   const card=nextPlanPromptCard(kind,previous);
   assert.equal(card.index,i);
   assert.ok(card.headline?.trim());
   assert.ok(card.line?.trim());
   heads.add(card.headline);lines.add(card.line);inks.add(card.ink);
   previous=card.index;
  }
  assert.equal(heads.size,20);assert.equal(lines.size,20);assert.equal(inks.size,5);
  assert.deepEqual(nextPlanPromptCard(kind,previous),nextPlanPromptCard(kind));
 }
});
