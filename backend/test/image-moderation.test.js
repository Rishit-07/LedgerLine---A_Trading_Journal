import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import {createChatImagePreparation,createImageModerator,createImageScreeningProbe} from '../src/image-moderation.js';

const color={r:60,g:120,b:220};
const makeImage=()=>sharp({create:{width:12,height:10,channels:3,background:color}}).png().toBuffer();
const verdict=(sexual,flagged=sexual)=>({results:[{flagged,categories:{sexual},category_applied_input_types:{sexual:['image']}}]});
const env={SHARED_IMAGE_MODERATION:'openai',OPENAI_MODERATION_API_KEY:'fake-test-key'};
const api=result=>async()=>({ok:true,json:async()=>result});

test('disabled screening never sends image bytes to a provider',async()=>{
 const moderation=createImageModerator({env:{},fetcher:()=>assert.fail('unexpected provider request')});
 const bytes=await makeImage();
 assert.equal(await createChatImagePreparation({moderation})(bytes,'u'),null);
 await moderation.verify(bytes,'u');
});

test('chat publishes the normalized JPEG that OpenAI screened, never the original',async()=>{
 const original=await makeImage();let checked;
 const moderation=createImageModerator({env,fetcher:async(url,{headers,body,redirect})=>{
  const {model,input}=JSON.parse(body);
  assert.equal(url,'https://api.openai.com/v1/moderations');
  assert.equal(redirect,'error');
  assert.equal(headers.Authorization,'Bearer '+env.OPENAI_MODERATION_API_KEY);
  assert.equal(model,'omni-moderation-latest');
  assert.equal(input.length,1);
  assert.deepEqual(Object.keys(input[0]).sort(),['image_url','type']);
  assert.equal(input[0].type,'image_url');
  assert.match(input[0].image_url.url,/^data:image\/jpeg;base64,/);
  checked=Buffer.from(input[0].image_url.url.split(',')[1],'base64');
  return api(verdict(false,true))(); // An unrelated overall flag is not our sexual-content decision.
 }});
 const normalized=await createChatImagePreparation({moderation})(original,'u');
 assert.deepEqual(normalized,checked);
 assert.notDeepEqual(normalized,original);
 assert.equal((await sharp(normalized).metadata()).format,'jpeg');
});

test('flagged, ambiguous, unavailable and malformed inputs never get released',async()=>{
 const img=await makeImage();
 for(const [fetcher,status] of [[api(verdict(true)),422],[api({results:[{categories:{sexual:false}}]}),503],
  [api({results:[{categories:{sexual:false},category_applied_input_types:{sexual:['text']}}]}),503],
  [api({results:[]}),503],[async()=>{throw new Error('connection lost');},503],[async()=>({ok:false}),503]]){
  const moderation=createImageModerator({env,fetcher});
  await assert.rejects(()=>createChatImagePreparation({moderation})(img,'u'),{status});
 }
 const missingKey=createImageModerator({env:{SHARED_IMAGE_MODERATION:'openai'},fetcher:()=>assert.fail('missing key')});
 await assert.rejects(()=>createChatImagePreparation({moderation:missingKey})(img,'u'),{status:503});
 const mock={active:()=>true,verify:()=>assert.fail('invalid bytes should never leave the app')};
 await assert.rejects(()=>createChatImagePreparation({moderation:mock})(Buffer.from('bad'),'u'),{status:415});
});

test('screening caps attempts per account',async()=>{
 const moderation=createImageModerator({env,fetcher:api(verdict(false)),now:()=>1});
 const img=await makeImage();
 for(let i=0;i<12;i++)await moderation.verify(img,'u');
 await assert.rejects(()=>moderation.verify(img,'u'),{status:429});
 await moderation.verify(img,'another-user');
});

test('profile, club and chat gates do not write rejected uploads',async()=>{
 const oldFetch=globalThis.fetch;
 const oldMode=process.env.SHARED_IMAGE_MODERATION,oldKey=process.env.OPENAI_MODERATION_API_KEY;
 try{
  Object.assign(process.env,env);
  globalThis.fetch=api(verdict(true));
  // Exercise the real upload handlers with a mocked provider.
  const {createProfilePictureHandler}=await import('../src/profile-picture.js');
  const {prepareClubUploads}=await import('../src/club-uploads.js');
  const {Readable}=await import('node:stream');
  const payload=(await makeImage()).toString('base64');
  const handler=createProfilePictureHandler({query:()=>assert.fail('flagged image persisted')},async()=>({uid:'profile'}));
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({image:payload}))]),{headers:{'content-type':'application/json'}});
  let status;
  await handler(req,{writeHead(code){status=code;},end(){}});
  assert.equal(status,422);
  await assert.rejects(()=>prepareClubUploads({action:'create',banner:payload},'club'),{status:422});
  await assert.rejects(()=>prepareClubUploads({action:'reply',mediaKind:'photo',media:payload},'club'),{status:422});
  const {createChat}=await import('../src/chat.js');
  const pool={query:async sql=>{
   if(sql.includes('JOIN chat_conversations')&&sql.includes('m.status'))return {rows:[{status:'active',kind:'group'}]};
   assert.fail('Flagged image progressed past the membership check');
  },connect:()=>assert.fail('Flagged chat upload tried to start a write transaction')};
  const {handler:chat}=createChat(pool,{authenticate:async()=>({uid:'chat-user'}),now:()=>0,
   notify:()=>assert.fail('Flagged chat upload tried to notify another user')});
  const sendChat=()=>chat(Object.assign(Readable.from([Buffer.from(JSON.stringify({
   action:'send',id:'a0b10000-1234-4321-9666-123456789abc',kind:'file',name:'photo.png',data:payload,
  }))]),{headers:{'content-type':'application/json'},method:'POST',url:'/api/chat'}),{writeHead(code){status=code;},end(){}});
  await sendChat();
  assert.equal(status,422);
  globalThis.fetch=async()=>({ok:false,status:429});
  await sendChat();
  assert.equal(status,503);

 }finally{
  globalThis.fetch=oldFetch;
  for(const [key,value] of [['SHARED_IMAGE_MODERATION',oldMode],['OPENAI_MODERATION_API_KEY',oldKey]]){
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 }
});


test('production requires a dedicated key for default activation and explicit off overrides it',async()=>{
 const config={NODE_ENV:'production',OPENAI_MODERATION_API_KEY:'fake-test-key'};
 const guard=createImageModerator({env:config,fetcher:api(verdict(false))});
 assert.equal(guard.active(),true);
 assert.equal(createImageModerator({env:{NODE_ENV:'production',OPENAI_API_KEY:'coach-key'}}).active(),false);
 assert.equal(createImageModerator({env:{...config,NODE_ENV:'development'}}).active(),false);
 config.SHARED_IMAGE_MODERATION='off';
 assert.equal(await createImageScreeningProbe(guard).check(),'off');
});

test('startup probe uses only a generated JPEG, once, and health reads the cached state',async()=>{
 let calls=0;
 const guard=createImageModerator({env:{NODE_ENV:'production',OPENAI_MODERATION_API_KEY:'test'},fetcher:async(_url,req)=>{
  calls++;
  const [{image_url}]=JSON.parse(req.body).input;
  const result=await sharp(Buffer.from(image_url.url.split(',')[1],'base64')).metadata();
  assert.equal(result.width,32);
  assert.equal(result.format,'jpeg');
  return api(verdict(false))();
 }});
 const check=createImageScreeningProbe(guard);
 assert.equal(check.status(),'not_checked');
 assert.deepEqual(await Promise.all([check.check(),check.check()]),['ready','ready']);
 assert.equal(check.status(),'ready');
 assert.equal(calls,1);
 const unavailable=createImageScreeningProbe(createImageModerator({env,fetcher:async()=>({ok:false})}));
 assert.equal(await unavailable.check(),'unavailable');
});
