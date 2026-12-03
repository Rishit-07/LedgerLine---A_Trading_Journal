import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createDashboardTourHandler} from '../src/dashboard-tour.js';

function route(pool){
  const handle=createDashboardTourHandler(pool,async(req,res)=>{
    if(req.uid)return {uid:req.uid};
    res.writeHead(401,{});res.end('{}');return null;
  });
  return async uid=>{
    let code,headers,body;
    await handle({uid,method:'POST',body:{uid:'another-account'}},{writeHead:(c,h)=>{code=c;headers=h;},end:value=>{body=JSON.parse(value);}});
    return {code,headers,body};
  };
}

test('Dashboard tour uses the authenticated account and fails closed before migration',async()=>{
  let queries=0;
  const get=route({query:async(sql,params)=>{
    queries++;
    assert.deepEqual(params,['signed-in']);
    assert.match(sql,/dashboard_tour_pending=false/);
    assert.match(sql,/onboarded_at IS NOT NULL/);
    throw Object.assign(Error('missing schema'),{code:'42703'});
  }});
  assert.equal((await get(null)).code,401);
  assert.equal(queries,0);
  const reply=await get('signed-in');
  assert.equal(reply.code,200);
  assert.deepEqual(reply.body,{show:false});
  assert.equal(reply.headers['Cache-Control'],'no-store');
});

const engine=process.env.CLUB_GOVERNANCE_PGLITE;
test('Dashboard tour appears once per new onboarded account, even from simultaneous visits',{skip:!engine},async()=>{
  const {PGlite}=await import(pathToFileURL(engine).href),db=new PGlite();
  try{
    await db.exec(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY,onboarded_at timestamptz);
      INSERT INTO ledgerline_accounts VALUES('existing');
      INSERT INTO user_profile VALUES('existing',now());`);
    await db.exec(await readFile(new URL('../../database/migrations/076_dashboard_tour.sql',import.meta.url),'utf8'));
    await db.exec(`INSERT INTO ledgerline_accounts(firebase_uid) VALUES('new'),('not-ready'),('another-account');
      INSERT INTO user_profile VALUES('new',now()),('not-ready',NULL),('another-account',now());`);
    const get=route(db);
    assert.equal((await get('existing')).body.show,false);
    assert.equal((await get('not-ready')).body.show,false);
    const visits=await Promise.all([get('new'),get('new'),get('new')]);
    assert.equal(visits.filter(r=>r.body.show).length,1);
    assert.equal((await get('new')).body.show,false);
    assert.equal((await get('another-account')).body.show,true);
    await db.exec("UPDATE user_profile SET onboarded_at=now() WHERE user_id='not-ready'");
    assert.equal((await get('not-ready')).body.show,true);
  }finally{await db.close();}
});
