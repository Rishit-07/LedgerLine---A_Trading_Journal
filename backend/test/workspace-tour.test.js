import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Readable} from 'node:stream';
import {appPages,adminPages,publicPages} from '../../frontend/src/routes.js';
import {workspaceGuides} from '../../src/config/workspace-guides.js';
import {createWorkspaceTourHandler} from '../src/workspace-tour.js';

test('All post-onboarding routes have exactly one guide, except Dashboard which has its own',()=>{
  assert.deepEqual(Object.keys(workspaceGuides).sort(),Object.keys({...appPages,...adminPages}).filter(key=>key!=='/dashboard').sort());
  assert.ok(publicPages.every(path=>!Object.hasOwn(workspaceGuides,path)));
});

function caller(pool){
  const handle=createWorkspaceTourHandler(pool,async(req,res)=>{
    if(req.uid)return {uid:req.uid};
    res.writeHead(401,{});res.end('{}');return null;
  },claims=>claims.uid==='reviewer');
  return async (uid,path)=>{
    const request=Readable.from([Buffer.from(JSON.stringify({page:path,uid:'forged'}))]);
    request.headers={'content-type':'application/json'};
    request.uid=uid;
    let code,body,headers;
    await handle(request,{writeHead:(c,h)=>{code=c;headers=h;},end:raw=>{body=JSON.parse(raw);}});
    return {code,body,headers};
  };
}

test('Page claim rejects invalid paths and unauthorized admin claims; missing schema fails closed',async()=>{
  let count=0;
  const call=caller({query:async(sql,params)=>{
    count++;
    assert.deepEqual(params,['new','/journal',false]);
    assert.match(sql,/NOT \(\$2=ANY\(a.workspace_tours_seen\)\)/);
    throw Object.assign(Error('missing'),{code:'42703'});
  }});
  assert.equal((await call(null,'/journal')).code,401);
  for(const invalid of ['/dashboard','/clubs/id','/auth','__proto__','/journal?tab=1'])assert.equal((await call('new',invalid)).code,400);
  assert.equal((await call('new','/admin')).code,404);
  assert.equal(count,0);
  const ok=await call('new','/journal');assert.deepEqual(ok.body,{show:false});assert.equal(ok.headers['Cache-Control'],'no-store');
});

const engine=process.env.CLUB_GOVERNANCE_PGLITE;
test('Eligible accounts claim each page once across sessions without re-showing Dashboard or affecting established accounts',{skip:!engine},async()=>{
  const {PGlite}=await import(pathToFileURL(engine).href),db=new PGlite();
  try{
    await db.exec(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY,dashboard_tour_pending boolean NOT NULL DEFAULT true);
      CREATE TABLE user_profile(user_id text PRIMARY KEY,onboarded_at timestamptz);
      INSERT INTO ledgerline_accounts VALUES('established',false),('dashboard-pending',true);
      INSERT INTO user_profile VALUES('established',now()),('dashboard-pending',now());`);
    await db.exec(await readFile(new URL('../../database/migrations/077_workspace_tours.sql',import.meta.url),'utf8'));
    await db.exec(`INSERT INTO ledgerline_accounts(firebase_uid) VALUES('new'),('later'),('reviewer');
      INSERT INTO user_profile VALUES('new',now()),('later',NULL);`);
    const call=caller(db);
    assert.equal((await call('established','/journal')).body.show,false);
    assert.equal((await call('later','/journal')).body.show,false);
    assert.equal((await call('dashboard-pending','/journal')).body.show,true);
    const visits=await Promise.all([call('new','/journal'),call('new','/journal'),call('new','/clubs')]);
    assert.equal(visits.filter(r=>r.body.show).length,2);
    assert.equal((await call('new','/journal')).body.show,false);
    assert.equal((await call('new','/clubs')).body.show,false);
    assert.equal((await call('new','/settings')).body.show,true);
    assert.equal((await call('reviewer','/admin/users')).body.show,true);
    assert.equal((await call('reviewer','/admin/users')).body.show,false);
    const {rows}=await db.query("SELECT dashboard_tour_pending FROM ledgerline_accounts WHERE firebase_uid='new'");
    assert.equal(rows[0].dashboard_tour_pending,true);
  }finally{await db.close();}
});
