import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {authorize,checkQuota,insufficient,validateReport,generateReport,reportApi} from '../src/reports.js';

test('AI off and free direct calls are rejected before generation',()=>{
 assert.throws(()=>authorize({plan:'pro',enabled:false},'full'),{status:403});
 assert.throws(()=>authorize({plan:'free',enabled:true},'full'),{status:403});
 authorize({plan:'free',enabled:true},'summary');
});
test('both minimum sample thresholds and weekly/monthly budgets are enforced',()=>{
 assert.ok(insufficient({trades:9,days:4}));assert.ok(insufficient({trades:12,days:2}));assert.equal(insufficient({trades:10,days:3}),false);
 assert.equal(insufficient({trades:10,days:0,tradeDays:3}),false);
 assert.equal(insufficient({trades:20,days:5,tradeDays:2}),true);
 assert.throws(()=>checkQuota({plan:'free',weekly_used:true}),{status:429});
 assert.throws(()=>checkQuota({plan:'mentor',used:30}),{status:429});
});
const facts=[{metric:'process_score',value:72,ids:['517']}];
const output=()=>({summary:'Review your checklist.',observations:[{text:'Look at process consistency.',metric:'process_score',value:72,trade_ids:['e0']}],focus:'Revisit your written rules.'});
test('validate evidence, citations and prose before replacing aliases with real trade links',()=>{
 assert.deepEqual(validateReport(JSON.stringify(output()),facts).observations[0].trade_ids,['517']);
 for(const edit of [r=>r.observations[0].value++,r=>r.focus='Score rose 90%',r=>r.observations[0].trade_ids=['foreign']]){
  const r=output();edit(r);assert.throws(()=>validateReport(JSON.stringify(r),facts));
 }
});
test('invalid model output is retried once',async()=>{
 let calls=0;await assert.rejects(generateReport({kind:'full',facts},{},async()=>{calls++;return '{}';}),{status:502});assert.equal(calls,2);
});

test('report generation recovers after a truncated reply and verifies the cited facts',async()=>{
 const budgets=[];
 const report=await generateReport({kind:'full',facts},{provider:'Groq',model:'openai/gpt-oss-120b',key:'test'},undefined,async (url,{body})=>{
  assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
  budgets.push(JSON.parse(body).max_completion_tokens);
  if(budgets.length===1) return Response.json({choices:[{finish_reason:'length',message:{content:'{"summary":'}}]});
  return Response.json({choices:[{finish_reason:'stop',message:{content:'```json\n'+JSON.stringify(output())+'\n```'}}]});
 });
 assert.deepEqual(budgets,[3600,7200]);
 assert.deepEqual(report.observations[0].trade_ids,['517']);
});

test('report endpoint saves and counts only a complete, validated review',async()=>{
 let saved=0,charged=0,calls=0;
 const client={
  release(){},
  async query(sql,args){
   if(sql.includes('FROM report_preferences')) return {rows:[{enabled:true,used:0}]};
   if(sql.includes('AS pro_until')) return {rows:[{pro_until:new Date()}]};
   if(sql.startsWith('WITH profile')) return {rows:[{
    numbers:{score:72,kept:0,checks:0,days:0,tradeDays:3,trades:10},broken:[],ids:['517'],start_day:'2026-12-01',
   }]};
   if(sql.startsWith('SELECT * FROM ai_reports')) return {rows:[]};
   if(sql.startsWith('INSERT INTO ai_reports')){saved++;return {rows:[{id:1,output:args[4]}]};}
   if(sql.startsWith('INSERT INTO ai_review_usage')) charged++;
   else assert.match(sql,/^(BEGIN|COMMIT|ROLLBACK|SELECT pg_advisory_xact_lock)/);
   return {rows:[]};
  },
 };
 const provider={provider:'Groq',model:'openai/gpt-oss-120b',key:'test'};
 let complete=false;
 const handler=reportApi({connect:async()=>client},async()=>({uid:'journal-owner'}),{
  provider,generate:(request,config)=>generateReport(request,config,undefined,async()=>{
   calls++;
   return Response.json({choices:[complete&&calls===4
    ?{finish_reason:'stop',message:{content:JSON.stringify({...output(),observations:[{...output().observations[0],trade_ids:['e2']}]})}}
    :{finish_reason:'length',message:{content:null}}]});
  }),
 });
 const post=async()=>{
  const req=Readable.from([Buffer.from('{"kind":"full","period":"month"}')]);
  Object.assign(req,{method:'POST',url:'/api/ai/report',headers:{'content-type':'application/json'}});
  const res={writeHead(status){this.status=status;},end(payload){this.body=JSON.parse(payload);}};
  await handler(req,res);
  return res;
 };
 const fallback=await post();
 assert.equal(fallback.status,200);
 assert.equal(fallback.body.fallback,true);
 assert.equal(fallback.body.output.observations.find(x=>x.metric==='closed_trades').value,10);
 assert.equal(fallback.body.output.observations.some(x=>x.metric==='trades_with_rule_breaks'),false);
 assert.deepEqual([saved,charged],[0,0]);
 complete=true;
 const success=await post();
 assert.equal(success.status,200);
 assert.deepEqual(success.body.output.observations[0].trade_ids,['517']);
 assert.deepEqual([saved,charged,calls],[1,1,4]);
});

test('all report attempts share a deadline, including retries for invalid JSON',async()=>{
 const signals=[];
 const report=await generateReport({kind:'full',facts},{},async(config,prompt,input,fetcher,limit,usage,{signal})=>{
  signals.push(signal);
  return signals.length===1?'{}':JSON.stringify(output());
 });
 assert.equal(signals.length,2);
 assert.equal(signals[0],signals[1]);
 assert.deepEqual(report.observations[0].trade_ids,['517']);
});

test('the model only writes sentences; metrics, values and citations are filled in from the recorded facts',async()=>{
 const two=[{metric:'process_score',value:72,ids:['517']},{metric:'journal_days',value:3,ids:[]}];
 const report=await generateReport({kind:'full',facts:two},{},async()=>JSON.stringify({summary:'Your process held steady.',notes:['Look at how consistent the checklist was.','A note with 5 digits is dropped.'],focus:'Revisit your written rules.'}));
 assert.deepEqual(report.observations.map(o=>[o.metric,o.value,o.trade_ids]),[['process_score',72,['517']]]);
 await assert.rejects(generateReport({kind:'full',facts:two},{},async()=>JSON.stringify({summary:'Fine.',notes:['','Has 3 numbers.'],focus:'Keep going.'})),{status:502});
});

test('a slow or busy first provider hands the review to the backup provider',async()=>{
 const used=[];
 const report=await generateReport({kind:'full',facts},{provider:'OpenRouter',model:'slow',fallback:{provider:'Groq',model:'fast'}},async(config)=>{
  used.push(config.model);
  if(config.model==='slow')throw Object.assign(new Error('busy'),{status:429,code:'ai_rate_limit'});
  return JSON.stringify(output());
 });
 assert.deepEqual(used,['slow','fast']);
 assert.deepEqual(report.observations[0].trade_ids,['517']);
});
