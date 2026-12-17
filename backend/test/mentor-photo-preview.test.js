import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import test from 'node:test';
import {encryptField} from '../src/field-crypto.js';
import {mentorVerification} from '../src/mentor-verification.js';

async function getPreview(uid,rows,suffix=''){
 const queried=[];
 const pool={async query(sql,args){
  assert.match(sql,/WHERE user_id=\$1/);
  queried.push(args);
  return {rows:rows.has(args[0])?[rows.get(args[0])]:[]};
 }};
 const auth=async(_req,res)=>{
  if(uid)return {uid};
  res.writeHead(401,{});res.end('{}');
 };
 const reply={writeHead(code,headers){this.code=code;this.headers=headers;},end(body){this.body=JSON.parse(body);}};
 await mentorVerification(pool,auth,null)({method:'GET',url:'/api/mentor-verification?preview=live-photo'+suffix},reply);
 return {...reply,queried};
}

test('only the signed-in applicant can read saved draft evidence, without caching',async t=>{
 const previous=process.env.FIELD_ENCRYPTION_KEY;
 process.env.FIELD_ENCRYPTION_KEY=randomBytes(32).toString('base64');
 t.after(()=>{if(previous===undefined)delete process.env.FIELD_ENCRYPTION_KEY;else process.env.FIELD_ENCRYPTION_KEY=previous;});
 const photo=Buffer.from('fixture evidence bytes').toString('base64');
 const rows=new Map([
  ['owner',{status:'draft',live_photo:encryptField(photo)}],
  ['submitted',{status:'pending',live_photo:encryptField(photo)}],
  ['empty',{status:'draft',live_photo:null}],
 ]);
 const own=await getPreview('owner',rows);
 assert.equal(own.code,200);
 assert.equal(own.headers['Cache-Control'],'no-store');
 assert.deepEqual(own.body,{live_photo_preview:photo});
 const other=await getPreview('other',rows,'&id=owner&uid=owner');
 assert.equal(other.code,404);
 assert.deepEqual(other.queried,[['other']]);
 assert.equal((await getPreview('submitted',rows)).code,404);
 assert.deepEqual((await getPreview('empty',rows)).body,{live_photo_preview:null});
 const anonymous=await getPreview(null,rows);
 assert.equal(anonymous.code,401);
 assert.deepEqual(anonymous.queried,[]);
});
